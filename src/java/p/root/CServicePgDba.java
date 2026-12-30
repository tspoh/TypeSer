package p.root;

import lombok.SneakyThrows;
import lombok.extern.slf4j.Slf4j;
import org.springframework.jdbc.core.ConnectionCallback;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import tools.jackson.databind.ObjectMapper;

import java.sql.CallableStatement;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.SQLException;
import java.sql.Types;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

@Service
@Slf4j
public class CServicePgDba {
    private final JdbcTemplate jdbcTemplate;
    private final ObjectMapper objectMapper;
    private final Optional<PgPublicationSnapshots> snapshots;
    private final EventJournal journal;
    @org.springframework.beans.factory.annotation.Autowired(required=false)
    private p.dev.FirstPublicationEvidence firstStartEvidence;
    @org.springframework.beans.factory.annotation.Autowired(required=false)
    private p.dev.LauncherLifecycle managedLifecycle;

    public CServicePgDba(JdbcTemplate jdbcTemplate, ObjectMapper objectMapper, Optional<PgPublicationSnapshots> snapshots, EventJournal journal) {
        this.jdbcTemplate = jdbcTemplate;
        this.objectMapper = objectMapper;
        this.snapshots = snapshots;
        this.journal = java.util.Objects.requireNonNull(journal);
    }

    @SneakyThrows
    private String invokeDbaCall(
            Connection connection,
            EntityRootEntryPoint entryPoint,
            PgRequest input,
            String inputJson
    ) {
        try (CallableStatement statement = connection.prepareCall(
                "CALL a_call_dba(?, ?, ?, ?, ?, ?, ?, ?, ?)")) {
            statement.setByte(1, entryPoint.getSiteId());
            statement.setInt(2, entryPoint.getId());
            statement.setString(3, input.browserOrigin());
            statement.setString(4, input.browserCookieHash());
            statement.setString(5, input.bootstrap());
            statement.setString(6, input.newCookieHash());
            statement.setString(7, input.proc());
            statement.setString(8, inputJson);
            statement.registerOutParameter(9, Types.OTHER);
            statement.execute();
            Object out = statement.getObject(9);
            return out == null ? null : out.toString();
        }
    }

    @SneakyThrows
    private String invokeConfigurationSaveFinalize(
            Connection connection,
            EntityRootEntryPoint entryPoint,
            String inputJson
    ) {
        try (CallableStatement statement = connection.prepareCall(
                "CALL a_call_dba_conf_save_finalize(?, ?, ?)")) {
            statement.setByte(1, entryPoint.getSiteId());
            statement.setString(2, inputJson);
            statement.registerOutParameter(3, Types.OTHER);
            statement.execute();
            Object out = statement.getObject(3);
            return out == null ? null : out.toString();
        }
    }

    @SneakyThrows
    private String mergeConfigurationSaveResponses(
            String synchronizedResponse,
            Map<?, ?> finalizeResult,
            boolean finalizeSuccessful
    ) {
        Map<?, ?> synchronizedResult = PgResponse.read(objectMapper, synchronizedResponse);
        Map<?, ?> baseResult = finalizeSuccessful ? synchronizedResult : finalizeResult;
        Map<String, Object> mergedResult = new LinkedHashMap<>();
        for (Map.Entry<?, ?> entry : baseResult.entrySet()) {
            mergedResult.put(String.valueOf(entry.getKey()), entry.getValue());
        }

        List<Object> messages = new ArrayList<>();
        appendConfigurationSaveMessages(messages, synchronizedResult.get("msg"));
        appendConfigurationSaveMessages(messages, finalizeResult.get("msg"));
        if (synchronizedResult.containsKey("msg") || finalizeResult.containsKey("msg")) {
            mergedResult.put("msg", messages);
        }
        return objectMapper.writeValueAsString(mergedResult);
    }

    private static void appendConfigurationSaveMessages(List<Object> target, Object value) {
        if (value == null) return;
        if (!(value instanceof Iterable<?> messages)) {
            throw new IllegalStateException("Configuration-save response msg must be an array");
        }
        for (Object message : messages) target.add(message);
    }

    @SneakyThrows
    private String invokeConfigurationSave(
            Connection connection,
            EntityRootEntryPoint entryPoint,
            PgRequest input,
            String inputJson,
            String schema,
            boolean firstPublicationOnly
    ) {
        if (!(input.data() instanceof Map<?, ?> payload) || !schema.equals(payload.get("schema_name"))) {
            throw new IllegalArgumentException("Configuration schema does not match the DBA entry point");
        }
        // Authenticate with the installed runtime before any DDL; conf-save authenticates again after reinstall.
        String admission = invokeDbaCall(connection, entryPoint,
                new PgRequest("init", Map.of(), false, null, null, true, "",
                        input.browserCookieHash(), input.browserOrigin(), ""), "{}");
        if (admission == null) return null;
        Map<?, ?> admitted = PgResponse.read(objectMapper, admission);
        if (!PgResponse.successful(admitted)) return admission;
        PgPublicationSnapshots.Prepared snapshot;
        try {
            if(jdbcTemplate.getDataSource() instanceof SelectedRuntimeDataSource selected){
                if(snapshots.isEmpty())throw new IllegalStateException("selected_snapshot_required");
                snapshots.get().requireOwner(selected);
            }
            snapshot = snapshots.isPresent() ? snapshots.get().prepare(entryPoint, connection.getCatalog(), payload) : null;
        }
        catch (Throwable error) { ConfigurationPublicationFailure.attach(error, "not_started"); throw error; }
        Throwable failure = null;
        boolean committed = false;
        boolean commitAttempted = false;
        boolean rollbackConfirmed = false;
        PublicationReadiness.Witness confirmation = null;
        String mergedResponse;
        long indexRevision = 0;
        int pendingIndexes = 0;
        try {
            connection.setAutoCommit(false);
            ConfigurationVersion.lockPublication(connection, schema);
            if (firstPublicationOnly) {
                try (var statement = connection.createStatement(); var result = statement.executeQuery(
                        "SELECT COALESCE((SELECT pg_version FROM a_runtime_publication WHERE singleton), 0)::text")) {
                    if (!result.next()) throw new IllegalStateException("Publication version query returned no row");
                    if (!"0".equals(result.getString(1))) {
                        connection.rollback();
                        rollbackConfirmed = true;
                        if (snapshot != null) snapshot.rolledBack();
                        return objectMapper.writeValueAsString(Map.of("ok", 0, "code", "first_publication_not_zero",
                                "publication_outcome", "not_started", "er", "The configuration is already published; first publication was not repeated."));
                    }
                }
            }
            if (snapshot == null) PgRuntimeInstaller.install(connection);
            else PgRuntimeInstaller.install(connection, snapshot.scripts());
            if (!firstPublicationOnly) {
                try (var batches = connection.prepareStatement("SET LOCAL typeser.batch_indexes = 'on'")) {
                    batches.execute();
                }
            }
            String responseJson = invokeDbaCall(connection, entryPoint, input, inputJson);
            if (responseJson == null) {
                connection.rollback();
                rollbackConfirmed = true;
                return objectMapper.writeValueAsString(Map.of("ok", 0, "publication_outcome", "rolled_back", "er", "Empty configuration-save response"));
            }
            Map<?, ?> response = PgResponse.read(objectMapper, responseJson);
            if (!PgResponse.successful(response)) {
                connection.rollback();
                rollbackConfirmed = true;
                return withOutcome(responseJson, "rolled_back");
            }
            if (!(input.data() instanceof Map<?, ?> inputMap) ||
                    !(inputMap.get("configuration_saved") instanceof List<?> configurationSaved)) {
                throw new IllegalStateException("Configuration payload has no OnConfigurationSaved command list");
            }
            String finalizeJson = objectMapper.writeValueAsString(
                    Map.of("configuration_saved", configurationSaved)
            );
            String finalizeResponse = invokeConfigurationSaveFinalize(
                    connection,
                    entryPoint,
                    finalizeJson
            );
            if (finalizeResponse == null) {
                connection.rollback();
                rollbackConfirmed = true;
                return objectMapper.writeValueAsString(Map.of("ok", 0, "publication_outcome", "rolled_back", "er", "Empty configuration-finalize response"));
            }
            Map<?, ?> finalizeResult = PgResponse.read(objectMapper, finalizeResponse);
            boolean finalizeSuccessful = PgResponse.successful(finalizeResult);
            mergedResponse = mergeConfigurationSaveResponses(
                    responseJson,
                    finalizeResult,
                    finalizeSuccessful
            );
            if (!finalizeSuccessful) {
                connection.rollback();
                rollbackConfirmed = true;
                return withOutcome(mergedResponse, "rolled_back");
            }
            try (var version = connection.prepareStatement("INSERT INTO a_runtime_publication(singleton, pg_version) VALUES(true, 1) ON CONFLICT(singleton) DO UPDATE SET pg_version = a_runtime_publication.pg_version + 1")) {
                version.executeUpdate();
            }
            PgRuntimeInstaller.sealPublication(connection);
            Map<String, Object> versionedResponse = PgResponse.read(objectMapper, mergedResponse);
            var version = ConfigurationVersion.read(connection, entryPoint.getId(), false);
            versionedResponse.put("configuration_version", version.json());
            if (versionedResponse.remove("pending_representation_indexes") instanceof Number pending && pending.intValue() > 0) {
                pendingIndexes = pending.intValue();
                indexRevision = Long.parseLong(version.pgVersion());
            }
            mergedResponse = objectMapper.writeValueAsString(versionedResponse);
            if (snapshot!=null && firstStartEvidence!=null && managedLifecycle!=null && firstStartEvidence.hasClaim(schema)) {
                var facts=PublicationReadiness.read(connection);
                if (!facts.initialized()) throw new IllegalStateException("Committed publication requires the real DBA1/application-user reference");
                confirmation=new PublicationReadiness.Witness(java.util.UUID.randomUUID().toString(),facts,snapshot.evidence(),snapshots.get().configurationSources(entryPoint));
            }
            if (snapshot != null) snapshot.committing();
            commitAttempted = true;
            connection.commit();
            committed = true;
        } catch (Throwable error) {
            failure = error;
            try {
                connection.rollback();
                rollbackConfirmed = true;
                if (snapshot != null) snapshot.rolledBack();
            } catch (Throwable rollbackError) {
                error.addSuppressed(rollbackError);
            }
            try {
                connection.setAutoCommit(true);
            } catch (Throwable resetError) {
                error.addSuppressed(resetError);
            }
            throw error;
        } finally {
            try {
                connection.setAutoCommit(true);
            } catch (Throwable resetError) {
                // Cleanup must not replace the publication error when the connection was lost.
                if (failure == null) {
                    if (committed && snapshot != null) {
                        try { snapshot.close(); } catch (Throwable closeError) { resetError.addSuppressed(closeError); }
                    }
                    ConfigurationPublicationFailure.attach(resetError, committed ? "committed_cleanup_failed" : rollbackConfirmed ? "rolled_back" : "rollback_unconfirmed");
                    throw resetError;
                }
                failure.addSuppressed(resetError);
            } finally {
                if (!committed && snapshot != null) {
                    try { snapshot.close(); }
                    catch (Throwable closeError) {
                        if (failure == null) {
                            ConfigurationPublicationFailure.attach(closeError, rollbackConfirmed ? "rolled_back" : "rollback_unconfirmed");
                            throw closeError;
                        }
                        failure.addSuppressed(closeError);
                    }
                }
                if (failure != null) ConfigurationPublicationFailure.attach(failure,
                        commitAttempted ? "commit_unknown" : rollbackConfirmed ? "rolled_back" : "rollback_unconfirmed");
            }
        }
        if (snapshot != null) {
            // This is deliberately outside the SQL rollback/failure-audit path: PG has committed.
            try (snapshot) {
                snapshot.committed();
            } catch (Exception snapshotError) {
                log.error("Configuration saved to PostgreSQL, but PG snapshot index could not be updated", snapshotError);
                var result = PgResponse.read(objectMapper, mergedResponse);
                var messages = new ArrayList<Object>();
                appendConfigurationSaveMessages(messages, result.get("msg"));
                messages.add("w: Configuration saved to PostgreSQL, but PG snapshot index could not be updated. Reconcile the database and local evidence; do not automatically repeat first publication.");
                result.put("msg", messages);
                result.put("pg_snapshot_saved", false);
                result.put("publication_outcome", "committed_snapshot_failed");
                if (pendingIndexes > 0) finishIndexes(connection, indexRevision, pendingIndexes, result);
                return objectMapper.writeValueAsString(result);
            }
        }
        var result = PgResponse.read(objectMapper, mergedResponse);
        result.put("publication_outcome", "committed");
        if (confirmation != null) {
            try {
                firstStartEvidence.confirmed(schema, managedLifecycle.runId(), confirmation);
                result.put("publication_evidence_id", confirmation.id());
                result.put("publication_run_id", managedLifecycle.runId());
            } catch (Exception error) {
                ConfigurationPublicationFailure.attach(error, "committed_snapshot_failed");
                throw error;
            }
        }
        if (pendingIndexes > 0) finishIndexes(connection, indexRevision, pendingIndexes, result);
        return objectMapper.writeValueAsString(result);
    }

    // The publication and snapshot are already committed. Each SELECT has its
    // own transaction so a failed batch can be resumed without replaying hooks.
    static void finishIndexes(Connection connection, long revision, int planned, Map<String, Object> result) {
        var messages = new ArrayList<Object>();
        appendConfigurationSaveMessages(messages, result.get("msg"));
        result.put("msg", messages);
        int built = 0;
        try {
            if (!connection.getAutoCommit()) throw new SQLException("Index batches require auto-commit");
            try (var batch = connection.prepareStatement("SELECT a_build_representation_index_batch(?)")) {
                batch.setLong(1, revision);
                while (built < planned) {
                    try (var rows = batch.executeQuery()) {
                        if (!rows.next()) throw new SQLException("Missing index batch result");
                        int count = rows.getInt(1);
                        if (rows.wasNull() || count < -1 || count > planned - built)
                            throw new SQLException("Unexpected index batch result");
                        if (count == -1) {
                            messages.add("w: Revision " + revision + " was committed and superseded. Check the current publication before deploying.");
                            result.replace("publication_outcome", "committed", "committed_superseded");
                            return;
                        }
                        if (count == 0) break; // Another runner drained this revision.
                        built += count;
                    }
                }
            }
            messages.add("d: Search and ordering indexes ready for revision " + revision + ". Planned after commit: " + planned);
        } catch (SQLException failure) {
            log.error("Publication {} committed. Index completion unconfirmed after {} of {} builds", revision, built, planned, failure);
            messages.add("w: Revision " + revision + " was committed. Index completion is unconfirmed. " +
                    "Check a_pending_representation_index and resume with a_build_representation_index_batch(" + revision +
                    "). Do not repeat Save to PG for this error.");
            result.replace("publication_outcome", "committed", "committed_indexes_pending");
        }
    }

    @SneakyThrows
    private String withOutcome(String response, String outcome) {
        var result = PgResponse.read(objectMapper, response);
        result.put("publication_outcome", outcome);
        return objectMapper.writeValueAsString(result);
    }

    @SneakyThrows
    public Map call(PgRequest input, EntityRootEntryPoint entryPoint) {
        return call(input, entryPoint, false);
    }

    /** Read-only admission/status for the registered managed first-start action. */
    @SneakyThrows
    public Map firstPublicationStatus(EntityRootEntryPoint point, String cookie, String origin) {
        var admission = call(new PgRequest("init", Map.of(), false, null, null, cookie, origin), point);
        if (!PgResponse.successful(admission)) return admission;
        return jdbcTemplate.execute((ConnectionCallback<Map>) connection -> {
            point.getSchema().select(connection);
            try (var statement = connection.createStatement(); var result = statement.executeQuery(
                    "SELECT COALESCE((SELECT pg_version FROM a_runtime_publication WHERE singleton), 0)::text")) {
                if (!result.next()) throw new IllegalStateException("Publication version query returned no row");
                return Map.of("ok", 1, "pg_version", result.getString(1));
            }
        });
    }

    @SneakyThrows
    public PublicationReadiness.Check publicationReadiness(EntityRootEntryPoint point,Object currentPayload,String runId) {
        if (firstStartEvidence==null || snapshots.isEmpty()) throw new IllegalStateException("Managed publication evidence is unavailable");
        var known=firstStartEvidence.state(point.getSchema().getId());
        return snapshots.get().inspect(known==null?null:known.witness(),point,currentPayload,
                matches -> readPublicationReadiness(point,known,matches,runId));
    }

    @SneakyThrows
    public PgPublicationSnapshots.ObservationInspection<PublicationReadiness.Check> observePublicationReadiness(EntityRootEntryPoint point,Object currentPayload,String runId) {
        if (firstStartEvidence==null || snapshots.isEmpty()) throw new IllegalStateException("Managed publication evidence is unavailable");
        var known=firstStartEvidence.state(point.getSchema().getId());
        return snapshots.get().inspectForObservation(known==null?null:known.witness(),point,currentPayload,
                matches -> readPublicationReadiness(point,known,matches,runId));
    }

    private PublicationReadiness.Check readPublicationReadiness(EntityRootEntryPoint point,p.dev.FirstPublicationEvidence.State known,boolean matches,String runId) {
        return jdbcTemplate.execute((ConnectionCallback<PublicationReadiness.Check>) connection -> {
            var infrastructure=ConfigurationVersion.selectAndLock(connection,point.getSchema());
            try {
                if(!infrastructure)throw new IllegalStateException("Configuration publication infrastructure is incomplete");
                return firstStartEvidence.compare(known,PublicationReadiness.read(connection),matches,runId);
            }
            finally { ConfigurationVersion.unlock(connection,point.getSchema().getId()); }
        });
    }

    @SneakyThrows
    public Map call(PgRequest input, EntityRootEntryPoint entryPoint, boolean firstPublicationOnly) {
        if (firstPublicationOnly && !"conf-save".equals(input.proc())) throw new IllegalArgumentException("First-publication flag requires conf-save");
        if (entryPoint.getRequestMode() != Enums.RequestMode.dba) {
            throw new Errors.ErrorCritical(
                    Errors.ErrorCode.WRONG_CORE_SITE_API,
                    "DBA API requires a dba entry point, got " + entryPoint.getRequestMode()
            );
        }
        var schema = entryPoint.getSchema();
        if (schema == null) {
            log.warn("no schema defined for site {}", entryPoint.getSiteId());
            return Map.of("ok", 0, "er", "no schema defined for site " + entryPoint.getSiteId());
        }
        String inputJson = objectMapper.writeValueAsString(input.data());
        String responseJson = jdbcTemplate.execute((ConnectionCallback<String>) connection -> {
            if (!connection.getAutoCommit()) {
                throw new IllegalStateException("a_call_dba requires a top-level JDBC call with autoCommit=true");
            }
            schema.select(connection);
            if (!"conf-save".equals(input.proc())) return invokeDbaCall(connection, entryPoint, input, inputJson);
            var journalSource = journal.prepare(connection, schema.getId());
            try {
                var result = invokeConfigurationSave(connection, entryPoint, input, inputJson, schema.getId(), firstPublicationOnly);
                boolean success = result != null && PgResponse.successful(PgResponse.read(objectMapper, result));
                journal.outcome(journalSource, "dba", "conf-save",
                        success ? "_$InfoBase$_.DBConfigUpdate" : "_$InfoBase$_.DBConfigUpdateError",
                        "conf-save", success, null);
                return result;
            } catch (Throwable primary) {
                journal.outcome(journalSource, "dba", "conf-save", "_$InfoBase$_.DBConfigUpdateError", "conf-save", false, primary);
                throw lombok.Lombok.sneakyThrow(primary);
            }
        });
        return responseJson != null
                ? PgResponse.read(objectMapper, responseJson)
                : Map.of("ok", 0, "er", "Error while DBA DB call");
    }
}
