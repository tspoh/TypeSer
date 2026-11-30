package p.root;

import lombok.SneakyThrows;
import lombok.extern.slf4j.Slf4j;
import org.springframework.jdbc.core.ConnectionCallback;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import tools.jackson.databind.ObjectMapper;

import java.sql.CallableStatement;
import java.sql.SQLException;
import java.sql.Types;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import java.sql.Connection;
import java.io.IOException;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.util.MultiValueMap;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;

@Service
@Slf4j
public class CServicePgRuntime {
    private final JdbcTemplate jdbcTemplate;
    private final ObjectMapper objectMapper;
    private final BrowserSessionService browserSessions;
    private final BlobImageProcessor blobImageProcessor;
    private final BlobDownloadSpool blobDownloadSpool;
    private final PgHookRunner hooks;
    private final EventJournal journal;

    public CServicePgRuntime(JdbcTemplate jdbcTemplate, ObjectMapper objectMapper,
                             BrowserSessionService browserSessions, BlobImageProcessor blobImageProcessor, BlobDownloadSpool blobDownloadSpool,
                             EventJournal journal) {
        this(jdbcTemplate, objectMapper, browserSessions, blobImageProcessor, blobDownloadSpool,
                new PgHookRunner(new PgHttpHookExecutor(new org.springframework.core.env.StandardEnvironment())), journal);
    }

    @org.springframework.beans.factory.annotation.Autowired
    public CServicePgRuntime(JdbcTemplate jdbcTemplate, ObjectMapper objectMapper,
                             BrowserSessionService browserSessions, BlobImageProcessor blobImageProcessor,
                             BlobDownloadSpool blobDownloadSpool, PgHookRunner hooks, EventJournal journal) {
        this.jdbcTemplate = jdbcTemplate;
        this.objectMapper = objectMapper;
        this.browserSessions = browserSessions;
        this.blobImageProcessor = blobImageProcessor;
        this.blobDownloadSpool = blobDownloadSpool;
        this.hooks = hooks;
        this.journal = java.util.Objects.requireNonNull(journal);
    }

    public record BlobOperation(int field_id, boolean clear, UUID mime) {}
    private record BlobPolicy(int role, int maxLength, int maxDimension, int maxPixels,
                              String sourceType, UUID defaultMime, java.util.List<BlobImageProcessor.Variant> variants) {}
    private record PlannedBlob(BlobOperation operation, BlobPolicy policy) {}
    private record PreparedBlob(int fieldId, boolean clear, UUID mime, byte[] data) {}

    public Map saveWithBlobs(EntityRootEntryPoint entryPoint, String browserCookieHash, String browserOrigin, String requestJson,
                             String blobsJson, MultiValueMap<String, MultipartFile> files, boolean production, String pgVersion,
                             String deployVersion, String byUser) {
        if (entryPoint.getRequestMode() != Enums.RequestMode.dev &&
                entryPoint.getRequestMode() != Enums.RequestMode.corp &&
                entryPoint.getRequestMode() != Enums.RequestMode.www) {
            return Map.of("ok", 0, "er", "Runtime API does not accept this entry point mode");
        }
        if (requestJson.length() > 1048576 || blobsJson.length() > 65536) {
            return Map.of("ok", 0, "er", "Upload metadata is too large");
        }
        var operations = objectMapper.readValue(blobsJson, BlobOperation[].class);
        var fieldIds = new java.util.HashSet<Integer>();
        long total = 0;
        int fileCount = 0;
        for (var operation : operations) {
            if (operation.field_id() <= 0 || !fieldIds.add(operation.field_id())) {
                return Map.of("ok", 0, "er", "Unknown or duplicate blob field");
            }
            var parts = files.get(Integer.toString(operation.field_id()));
            if (operation.clear()) {
                if (parts != null || operation.mime() != null) return Map.of("ok", 0, "er", "Clear must not contain data or MIME");
            } else {
                if (parts == null || parts.size() != 1) return Map.of("ok", 0, "er", "Each upload requires exactly one file");
                total += parts.getFirst().getSize();
                fileCount++;
            }
        }
        if (operations.length == 0 || operations.length > 128 || total > 67108864 || files.size() != fileCount) {
            return Map.of("ok", 0, "er", "Invalid upload parts or request exceeds 64 MiB");
        }
        return jdbcTemplate.execute((ConnectionCallback<Map>) connection -> {
            if (!connection.getAutoCommit()) throw new IllegalStateException("Blob save requires its own transaction");
            entryPoint.getSchema().select(connection);
            var journalSource = journal.prepare(connection, entryPoint.getSchema().getId());
            boolean journalStarted = false;
            boolean journalSuccess = false;
            Throwable journalPrimary = null;
            ConfigurationVersion.lock(connection, entryPoint.getSchema().getId());
            try {
                var publication = ConfigurationVersion.read(connection, entryPoint.getId(), production);
                if (!publication.accepts(pgVersion, deployVersion)) return publication.refusal();
                journalStarted = true;
                connection.setAutoCommit(false);
                var browserUser = browserSessions.authenticate(connection, entryPoint, browserCookieHash, browserOrigin);
                if (browserUser == null) {
                    connection.rollback();
                    return publication.withVersion(Map.of("ok", 0, "er", "Authentication required"));
                }
                try (var admission = connection.prepareCall("CALL a_admit_blob_write(?, ?, ?, ?, ?, ?, ?, ?)")) {
                    admission.setString(1, entryPoint.getRequestMode().toString());
                    admission.setByte(2, entryPoint.getSiteId());
                    admission.setInt(3, entryPoint.getId());
                    admission.setString(4, browserOrigin);
                    admission.setString(5, browserCookieHash);
                    admission.setString(6, requestJson);
                    admission.setString(7, byUser);
                    admission.registerOutParameter(8, Types.OTHER);
                    admission.execute();
                    Map response = PgResponse.read(objectMapper, admission.getObject(8).toString());
                    if (!PgResponse.successful(response)) {
                        connection.rollback();
                        return publication.withVersion(response);
                    }
                }
                UUID objectType;
                java.util.List<PreparedBlob> prepared;
                try {
                    objectType = requestObjectType(requestJson);
                    var plan = planBlobs(connection, entryPoint.getSiteId(), objectType, operations, files);
                    prepared = prepareBlobs(connection, plan, files);
                } catch (IOException error) {
                    connection.rollback();
                    return publication.withVersion(Map.of("ok", 0, "er", error.getMessage()));
                }
                try (var create = connection.createStatement()) {
                    create.execute("CREATE TEMP TABLE a_blob_upload(field_id integer PRIMARY KEY, mime uuid, " +
                            "clear boolean NOT NULL, data bytea, candidate_rel regclass) ON COMMIT DROP");
                }
                for (var upload : prepared) {
                    try (var insert = connection.prepareStatement("INSERT INTO pg_temp.a_blob_upload(field_id,mime,clear,data) VALUES(?,?,?,?)")) {
                        insert.setInt(1, upload.fieldId());
                        insert.setObject(2, upload.mime());
                        insert.setBoolean(3, upload.clear());
                        if (upload.clear()) {
                            insert.setNull(4, Types.BINARY);
                            insert.executeUpdate();
                        } else {
                            insert.setBytes(4, upload.data());
                            insert.executeUpdate();
                        }
                    }
                }
                try (var statement = connection.prepareCall("CALL a_finish_blob_write(?, ?)")) {
                    statement.setString(1, requestJson);
                    statement.registerOutParameter(2, Types.OTHER);
                    statement.execute();
                    Map response = PgResponse.read(objectMapper, statement.getObject(2).toString());
                    if (PgResponse.successful(response)) {
                        try (var check = connection.createStatement(); var remaining = check.executeQuery("SELECT count(*) FROM pg_temp.a_blob_upload")) {
                            remaining.next();
                            if (remaining.getInt(1) != 0) throw new SQLException("Blob operations were not consumed");
                        }
                        connection.commit();
                        journalSuccess = true;
                    } else connection.rollback();
                    return publication.withVersion(response);
                }
            } catch (SQLException | RuntimeException | Error error) {
                journalPrimary = error;
                throw error;
            } finally {
                try {
                    if (!connection.isClosed()) {
                        try {
                            if (!connection.getAutoCommit()) connection.rollback();
                        } finally {
                            try { connection.setAutoCommit(true); }
                            finally { ConfigurationVersion.unlock(connection, entryPoint.getSchema().getId()); }
                        }
                    }
                } finally {
                    if (journalStarted) journal.outcome(journalSource, entryPoint.getRequestMode().toString(),
                            "save_obj", "Blob.Save", "blob-save", journalSuccess, journalPrimary);
                }
            }
        });
    }

    private UUID requestObjectType(String requestJson) throws IOException {
        Object raw = objectMapper.readValue(requestJson, Map.class).get("1");
        if (!(raw instanceof String value)) throw new IOException("Save object request has no object type");
        try {
            return UUID.fromString(value);
        } catch (IllegalArgumentException error) {
            throw new IOException("Save object request has an invalid object type", error);
        }
    }

    private java.util.List<PlannedBlob> planBlobs(Connection connection, byte siteId, UUID objectType,
                                                BlobOperation[] operations, MultiValueMap<String, MultipartFile> files)
            throws SQLException, IOException {
        var plan = new ArrayList<PlannedBlob>();
        var generatedFields = new java.util.HashSet<Integer>();
        boolean images = false;
        for (var operation : operations) {
            BlobPolicy policy = blobPolicy(connection, siteId, objectType, operation.field_id());
            if (policy == null) throw new IOException("Blob field is unavailable for this type and site");
            if (policy.role() == 2) throw new IOException("Processed image variants cannot be written directly");
            if (policy.role() != 0 && policy.role() != 1) throw new IOException("Unknown blob image processing role");
            if (!generatedFields.add(operation.field_id())) throw new IOException("Duplicate processed image target field");
            if (!operation.clear()) {
                var size = files.getFirst(Integer.toString(operation.field_id())).getSize();
                if (size < 0 || size > policy.maxLength()) throw new IOException("Blob exceeds the published max_length policy");
                UUID mime = operation.mime() == null ? policy.defaultMime() : operation.mime();
                try (var statement = connection.prepareStatement("SELECT 1 FROM sys_mime_type WHERE \"ref$\" = ?")) {
                    statement.setObject(1, mime);
                    try (var rows = statement.executeQuery()) {
                        if (mime == null || !rows.next()) throw new IOException("Unknown MIME reference");
                    }
                }
                images |= policy.role() == 1;
            }
            for (var variant : policy.variants()) {
                var target = blobPolicy(connection, siteId, objectType, variant.fieldId());
                if (target == null || target.role() != 2) throw new IOException("Processed image target field is unavailable");
                if (!generatedFields.add(variant.fieldId())) throw new IOException("Duplicate processed image target field");
            }
            plan.add(new PlannedBlob(operation, policy));
        }
        if (generatedFields.size() > 128) throw new IOException("Processed blob request exceeds the atomic upload limits");
        if (images) { mimeReference(connection, "image/png"); mimeReference(connection, "image/jpeg"); }
        return plan;
    }

    private java.util.List<PreparedBlob> prepareBlobs(Connection connection, java.util.List<PlannedBlob> plan,
                                                       MultiValueMap<String, MultipartFile> files) throws SQLException, IOException {
        var prepared = new ArrayList<PreparedBlob>();
        long preparedBytes = 0;
        for (var item : plan) {
            var operation = item.operation();
            var policy = item.policy();
            if (policy.role() == 0) {
                byte[] data = operation.clear() ? null : files.getFirst(Integer.toString(operation.field_id())).getBytes();
                prepared.add(new PreparedBlob(operation.field_id(), operation.clear(), operation.mime(), data));
                if (data != null) preparedBytes += data.length;
                continue;
            }
            if (operation.clear()) {
                prepared.add(new PreparedBlob(operation.field_id(), true, null, null));
                for (var variant : policy.variants()) {
                    prepared.add(new PreparedBlob(variant.fieldId(), true, null, null));
                }
                continue;
            }
            var part = files.getFirst(Integer.toString(operation.field_id()));
            var outputs = blobImageProcessor.process(part.getBytes(), new BlobImageProcessor.Plan(
                    operation.field_id(), policy.maxDimension(), policy.maxPixels(), policy.variants()));
            for (var output : outputs.entrySet()) {
                UUID mime = mimeReference(connection, output.getValue().contentType());
                byte[] data = output.getValue().data();
                preparedBytes += data.length;
                prepared.add(new PreparedBlob(output.getKey(), false, mime, data));
            }
        }
        if (prepared.size() > 128 || preparedBytes > 67108864) {
            throw new IOException("Processed blob request exceeds the atomic upload limits");
        }
        return prepared;
    }

    private BlobPolicy blobPolicy(Connection connection, byte siteId, UUID objectType, int fieldId) throws SQLException {
        String sql = """
                SELECT p.max_length, p.image_role, p.image_source_type, p.image_max_dimension, p.image_max_pixels, p.default_mime
                  FROM a_type_map tm
                  JOIN a_type_field_map fm ON fm.owner_id = tm.id AND fm.field_id = ?::text AND fm.field_typ = 'a'
                  JOIN a_type_map bt ON bt.id = fm.field_type_id AND bt.typ = 'md_blob'
                  CROSS JOIN LATERAL a_blob_type_policy(fm.field_type_id) p
                 WHERE tm.id = a_www_persistent_type_id(?) AND tm.pg_object_kind = 'table'
                   AND a_runtime_site_ref(?) = ANY(tm.sites)
                """;
        try (var statement = connection.prepareStatement(sql)) {
            statement.setInt(1, fieldId);
            statement.setObject(2, objectType);
            statement.setByte(3, siteId);
            try (var result = statement.executeQuery()) {
                if (!result.next()) return null;
                int role = result.getInt("image_role");
                var variants = new ArrayList<BlobImageProcessor.Variant>();
                if (role == 1) {
                    String variantSql = """
                            SELECT tf.field_id::integer, tp.image_max_dimension
                              FROM a_type_map tm
                              JOIN a_type_field_map sf ON sf.owner_id = tm.id AND sf.field_id = ?::text
                              JOIN a_type_field_map tf ON tf.owner_id = tm.id AND tf.field_typ = 'a'
                              CROSS JOIN LATERAL a_blob_type_policy(tf.field_type_id) tp
                             WHERE tm.id = a_www_persistent_type_id(?)
                               AND tp.image_role = 2 AND tp.image_source_type = sf.field_type_id
                             ORDER BY tf.field_id::integer
                            """;
                    try (var targets = connection.prepareStatement(variantSql)) {
                        targets.setInt(1, fieldId);
                        targets.setObject(2, objectType);
                        try (var rows = targets.executeQuery()) {
                            while (rows.next()) variants.add(new BlobImageProcessor.Variant(
                                    rows.getInt("field_id"), rows.getInt("image_max_dimension")));
                        }
                    }
                }
                return new BlobPolicy(role, result.getInt("max_length"), result.getInt("image_max_dimension"),
                        result.getInt("image_max_pixels"), result.getString("image_source_type"), result.getObject("default_mime", UUID.class), variants);
            }
        }
    }

    static UUID mimeReference(Connection connection, String contentType) throws SQLException, IOException {
        try (var statement = connection.prepareStatement("SELECT \"ref$\"::pg_catalog.uuid FROM sys_mime_type WHERE \"content_type$\" = ?")) {
            statement.setString(1, contentType);
            try (var result = statement.executeQuery()) {
                if (!result.next()) throw new IOException("Processed image MIME is not published");
                return result.getObject(1, UUID.class);
            }
        }
    }

    public void readBlob(EntityRootEntryPoint entryPoint, String browserCookieHash, String browserOrigin, String byUser,
                         String owner, int field, int version,
                         HttpServletRequest request, HttpServletResponse response) {
        UUID ownerId;
        try {
            ownerId = UUID.fromString(owner);
            if (!ownerId.toString().equals(owner) || field <= 0 || version <= 0) throw new IllegalArgumentException();
        } catch (IllegalArgumentException error) {
            response.setStatus(404);
            response.setHeader("Cache-Control", "no-store");
            return;
        }
        if (entryPoint.getSchema() == null) { response.setStatus(404); response.setHeader("Cache-Control", "no-store"); return; }
        try (var spool = blobDownloadSpool.tryAcquire()) {
            if (spool == null) { refuseBlobCapacity(response); return; }
            boolean body = Boolean.TRUE.equals(jdbcTemplate.execute((ConnectionCallback<Boolean>) connection -> {
            if (!connection.getAutoCommit()) throw new IllegalStateException("Blob read requires its own snapshot");
            entryPoint.getSchema().select(connection);
            int isolation = connection.getTransactionIsolation();
            ConfigurationVersion.lock(connection, entryPoint.getSchema().getId());
            try {
                connection.setTransactionIsolation(Connection.TRANSACTION_REPEATABLE_READ);
                connection.setAutoCommit(false);
                var browserUser = browserSessions.authenticate(connection, entryPoint, browserCookieHash, browserOrigin);
                if (browserUser == null) {
                    if (entryPoint.getRequestMode() != Enums.RequestMode.www || (byUser != null && !byUser.isBlank()) ||
                            (browserCookieHash != null && !browserCookieHash.isBlank())) {
                        response.setStatus(HttpServletResponse.SC_UNAUTHORIZED);
                        response.setHeader("Cache-Control", "no-store");
                        return false;
                    }
                    try (var visitorContext = connection.prepareCall("CALL a_set_blob_visitor_context(?, ?, ?)")) {
                        visitorContext.setString(1, entryPoint.getRequestMode().toString());
                        visitorContext.setByte(2, entryPoint.getSiteId());
                        visitorContext.registerOutParameter(3, Types.BOOLEAN);
                        visitorContext.execute();
                        if (!visitorContext.getBoolean(3)) {
                            response.setStatus(HttpServletResponse.SC_FORBIDDEN);
                            response.setHeader("Cache-Control", "no-store");
                            return false;
                        }
                    }
                } else {
                    try (var userContext = connection.prepareCall("CALL a_set_blob_user_context(?, ?, ?, ?, ?)")) {
                        userContext.setString(1, entryPoint.getRequestMode().toString());
                        userContext.setByte(2, entryPoint.getSiteId());
                        userContext.setObject(3, browserUser);
                        userContext.setString(4, byUser);
                        userContext.registerOutParameter(5, Types.BOOLEAN);
                        userContext.execute();
                        if (!userContext.getBoolean(5)) {
                            response.setStatus(HttpServletResponse.SC_FORBIDDEN);
                            response.setHeader("Cache-Control", "no-store");
                            return false;
                        }
                    }
                }
                var publication = ConfigurationVersion.read(connection, entryPoint.getId(), Boolean.TRUE.equals(request.getAttribute("productionRuntime")));
                response.setHeader("X-Configuration-Version", publication.header());
                var pgVersion = request.getParameter("pg_version");
                var deployVersion = request.getParameter("deploy_version");
                if (!publication.accepts(pgVersion != null ? pgVersion : request.getHeader("X-PG-Version"),
                        deployVersion != null ? deployVersion : request.getHeader("X-Deploy-Version"))) {
                    response.setStatus(HttpServletResponse.SC_CONFLICT);
                    response.setHeader("Cache-Control", "no-store");
                    return false;
                }
                boolean prepared = prepareBlob(connection, ownerId, field, version, entryPoint.getSiteId(), request, response, spool);
                connection.commit();
                return prepared;
            } catch (IOException error) {
                throw new SQLException("Blob response stream failed", error);
            } finally {
                try { if (!connection.getAutoCommit()) connection.rollback(); }
                finally {
                    try { connection.setAutoCommit(true); connection.setTransactionIsolation(isolation); }
                    finally { ConfigurationVersion.unlock(connection, entryPoint.getSchema().getId()); }
                }
            }
            }));
            spool.prepared(); // JDBC callback and connection release finished before any HTTP body write.
            if (body) spool.send(response.getOutputStream());
        } catch (IOException error) {
            throw new java.io.UncheckedIOException("Blob response stream failed", error);
        }
    }

    private boolean prepareBlob(Connection connection, UUID owner, int field, int version, byte siteId,
                            HttpServletRequest request, HttpServletResponse response, BlobDownloadSpool.Lease spool) throws SQLException, IOException {
        try (var statement = connection.prepareStatement("SELECT * FROM a_blob_read(?, ?, ?, ?, ?, ?)")) {
            statement.setObject(1, owner);
            statement.setInt(2, field);
            statement.setInt(3, version);
            statement.setByte(4, siteId);
            statement.setInt(5, 0);
            statement.setInt(6, 0);
            int size;
            String mime;
            try (var header = statement.executeQuery()) {
                if (!header.next()) { response.setStatus(404); response.setHeader("Cache-Control", "no-store"); return false; }
                size = header.getInt("size");
                mime = header.getString("content_type");
            }
            String etag = "\"" + owner + ":" + field + ":" + version + "\"";
            response.setHeader("ETag", etag);
            // A versioned URL is immutable; each accepted content change gets a new URL.
            response.setHeader("Cache-Control", "private, no-cache");
            response.setHeader("Accept-Ranges", "bytes");
            response.setContentType(mime);
            // Validate existence/version before honoring a conditional request.
            if (etag.equals(request.getHeader("If-None-Match"))) { response.setStatus(304); return false; }
            int start = 0;
            int end = size - 1;
            String range = request.getHeader("Range");
            String ifRange = request.getHeader("If-Range");
            if (!"HEAD".equals(request.getMethod()) && range != null && (ifRange == null || etag.equals(ifRange))) {
                try {
                    if (!range.matches("bytes=[0-9]*-[0-9]*")) throw new IllegalArgumentException();
                    var bounds = range.substring(6).split("-", -1);
                    if (bounds[0].isEmpty()) {
                        long suffix = Long.parseLong(bounds[1]);
                        if (suffix <= 0) throw new IllegalArgumentException();
                        start = (int) Math.max(0L, size - suffix);
                    } else {
                        start = Math.toIntExact(Long.parseLong(bounds[0]));
                        if (!bounds[1].isEmpty()) end = (int) Math.min(end, Long.parseLong(bounds[1]));
                    }
                    if (start > end || start >= size) throw new IllegalArgumentException();
                    response.setStatus(206);
                    response.setHeader("Content-Range", "bytes " + start + "-" + end + "/" + size);
                } catch (IllegalArgumentException | ArithmeticException error) {
                    response.setStatus(416);
                    response.setHeader("Cache-Control", "no-store");
                    response.setHeader("Content-Range", "bytes */" + size);
                    return false;
                }
            }
            response.setContentLengthLong((long) end - start + 1);
            if ("HEAD".equals(request.getMethod())) return false;
            try (var body = spool.prepare((long) end - start + 1)) {
                if (body == null) { refuseBlobCapacity(response); return false; }
                for (int offset = start; offset <= end;) {
                int length = Math.min(262144, end - offset + 1);
                statement.setInt(5, offset);
                statement.setInt(6, length);
                try (var chunk = statement.executeQuery()) {
                    if (!chunk.next()) throw new SQLException("Blob disappeared inside a repeatable snapshot");
                    byte[] data = chunk.getBytes("data");
                    if (data.length != length) throw new SQLException("Incomplete blob range");
                    body.write(data);
                }
                offset += length;
                }
            }
            return true;
        }
    }

    private void refuseBlobCapacity(HttpServletResponse response) {
        response.reset();
        response.setStatus(HttpServletResponse.SC_SERVICE_UNAVAILABLE);
        response.setHeader("Cache-Control", "no-store");
        response.setHeader("Retry-After", "1");
    }

    private SQLException sqlCause(Throwable error) {
        Throwable current = error;
        while (current != null) {
            if (current instanceof SQLException sqlError) return sqlError;
            Throwable next = current.getCause();
            if (next == current) break;
            current = next;
        }
        return null;
    }

    private boolean debugAllowed(PgRequest input, EntityRootEntryPoint entryPoint) {
        var schema = entryPoint.getSchema();
        var requestMode = entryPoint.getRequestMode();
        if (schema == null || requestMode == null || (
                requestMode != Enums.RequestMode.www &&
                        requestMode != Enums.RequestMode.corp &&
                        requestMode != Enums.RequestMode.dev)) {
            return false;
        }

        try {
            Boolean allowed = jdbcTemplate.execute((ConnectionCallback<Boolean>) connection -> {
                if (!connection.getAutoCommit()) {
                    throw new IllegalStateException("a_runtime_debug_allowed requires autoCommit=true");
                }
                schema.select(connection);
                try (CallableStatement statement = connection.prepareCall(
                        "CALL a_runtime_debug_allowed(?, ?, ?, ?, ?, ?, ?)")) {
                    statement.setString(1, requestMode.toString());
                    statement.setByte(2, entryPoint.getSiteId());
                    statement.setInt(3, entryPoint.getId());
                    statement.setString(4, input.browserOrigin());
                    statement.setString(5, input.browserCookieHash());
                    statement.setString(6, input.byUser());
                    statement.registerOutParameter(7, Types.BOOLEAN);
                    statement.execute();
                    return statement.getBoolean(7) && !statement.wasNull();
                }
            });
            return Boolean.TRUE.equals(allowed);
        } catch (Exception error) {
            log.warn("Cannot resolve debug permission for site {}", entryPoint.getSiteId(), error);
            return false;
        }
    }

    public Map<String, Object> callForBrowser(PgRequest input, EntityRootEntryPoint entryPoint) {
        return callForBrowser(input, entryPoint, null);
    }

    public Map<String, Object> callForBrowser(PgRequest input, EntityRootEntryPoint entryPoint,
                                                Map<String, Double> timings) {
        try {
            return call(input, entryPoint, timings);
        } catch (Exception error) {
            log.error("Browser runtime call failed for site {}", entryPoint.getSiteId(), error);
            SQLException sqlError = sqlCause(error);
            String debugMessage;
            if (sqlError == null) {
                debugMessage = "Java Error:" + error.getClass().getSimpleName() + "-" +
                        (error.getMessage() == null ? "<no message>" : error.getMessage());
            } else {
                debugMessage = "SQL Error:" +
                        (sqlError.getSQLState() == null ? "<NULL>" : sqlError.getSQLState()) + "-" +
                        (sqlError.getMessage() == null ? "<no message>" : sqlError.getMessage());
            }

            Map<String, Object> result = new LinkedHashMap<>();
            result.put("ok", 0);
            var messages = new ArrayList<String>();
            if (error instanceof PgHookReceipt.UncertainContinuation) {
                result.put("code", "hook_uncertain");
                messages.add("e:" + error.getMessage());
            } else {
                messages.add("e:Unknown DB Error");
            }
            if (debugAllowed(input, entryPoint)) messages.add("d:" + debugMessage);
            result.put("msg", messages);
            return result;
        }
    }

    @SneakyThrows
    public Map call(PgRequest input, EntityRootEntryPoint entryPoint) {
        return call(input, entryPoint, null);
    }

    @SneakyThrows
    public Map call(PgRequest input, EntityRootEntryPoint entryPoint, Map<String, Double> timings) {
        var requestMode = entryPoint.getRequestMode();
        if (requestMode != Enums.RequestMode.www &&
                requestMode != Enums.RequestMode.corp &&
                requestMode != Enums.RequestMode.dev) {
            throw new Errors.ErrorCritical(
                    Errors.ErrorCode.WRONG_CORE_SITE_API,
                    "Runtime API does not accept " + requestMode + " entry points"
            );
        }
        var schema = entryPoint.getSchema();
        if (schema == null) {
            log.warn("no schema defined for site {}", entryPoint.getSiteId());
            return Map.of("ok", 0, "er", "no schema defined for site " + entryPoint.getSiteId());
        }
        String inputJson = objectMapper.writeValueAsString(input.data());
        var initial = runtimePhase(input, entryPoint, inputJson, timings);
        return hooks.run(initial, new PgHookRunner.Authority(schema.getId(), entryPoint.getId(), entryPoint.getSiteId(), requestMode.toString()),
                new PgHookRunner.Continuation() {
                    private java.util.UUID receiptToken;
                    public PgHookProtocol.Terminal claim(PgHookProtocol.HttpHook hook) {
                        var phase = hookPhase(input, entryPoint, inputJson, hook, null, true);
                        if (!(phase instanceof PgHookProtocol.Terminal terminal)) throw new IllegalStateException("Claim cannot yield a hook");
                        receiptToken = PgHookReceipt.claimToken(terminal.value());
                        return terminal;
                    }
                    public PgHookProtocol.Phase complete(PgHookProtocol.HttpHook hook, PgHookProtocol.HttpResult result) {
                        try {
                            if (!PgHookReceipt.record(jdbcTemplate, objectMapper, schema, hook, receiptToken, result)) {
                                throw new PgHookReceipt.UncertainContinuation(null);
                            }
                            return hookPhase(input, entryPoint, inputJson, hook, result, false);
                        } catch (PgHookReceipt.UncertainContinuation error) {
                            throw error;
                        } catch (Exception error) {
                            throw new PgHookReceipt.UncertainContinuation(error);
                        }
                    }
                });
    }

    private PgHookProtocol.Phase runtimePhase(PgRequest input, EntityRootEntryPoint entryPoint, String inputJson, Map<String, Double> timings) {
        return runtimePhase(input, entryPoint, inputJson, timings, false);
    }

    Map<String, Object> webSocketPhase(PgRequest input, EntityRootEntryPoint entryPoint) {
        if (!"web_socket".equals(input.proc()) || !java.util.List.of(Enums.RequestMode.dev,
                Enums.RequestMode.corp, Enums.RequestMode.www).contains(entryPoint.getRequestMode())) {
            throw new IllegalArgumentException("Invalid WebSocket transport context");
        }
        var phase = runtimePhase(input, entryPoint, objectMapper.writeValueAsString(input.data()), null, true);
        if (!(phase instanceof PgHookProtocol.Terminal terminal)) throw new IllegalStateException("WebSocket cannot yield a hook");
        return terminal.value();
    }

    private PgHookProtocol.Phase runtimePhase(PgRequest input, EntityRootEntryPoint entryPoint, String inputJson,
                                               Map<String, Double> timings, boolean webSocket) {
        var requestMode = entryPoint.getRequestMode();
        var schema = entryPoint.getSchema();
        long poolStart = System.nanoTime();
        return jdbcTemplate.execute((ConnectionCallback<PgHookProtocol.Phase>) connection -> {
            if (timings != null) timings.put("pool", (System.nanoTime() - poolStart) / 1_000_000.0);
            if (!connection.getAutoCommit()) {
                throw new IllegalStateException("a_call_runtime requires a top-level JDBC call with autoCommit=true");
            }
            var journalSource = journal.prepare(connection, schema.getId());
            try {
                long admissionStart = System.nanoTime();
                boolean relationsPresent = ConfigurationVersion.selectAndLock(connection, schema);
                try {
                    var publication = ConfigurationVersion.readSelected(connection, entryPoint.getId(), input.production(), relationsPresent);
                    if (timings != null) timings.put("admission", (System.nanoTime() - admissionStart) / 1_000_000.0);
                    boolean init = input.applicationInit() && "init".equals(input.proc());
                    if (input.production() && (init ? !publication.ready() : !publication.accepts(input.pgVersion(), input.deployVersion()))) return new PgHookProtocol.Terminal(publication.refusal());
                    try (CallableStatement statement = connection.prepareCall(
                            webSocket ? "CALL a_call_runtime(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, false, true, ?::inet)"
                                    : "CALL a_call_runtime(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, false, false, ?::inet)")) {
                        Throwable journalPrimary = null;
                        try {
                            statement.setString(1, requestMode.toString());
                            statement.setByte(2, entryPoint.getSiteId());
                            statement.setInt(3, entryPoint.getId());
                            statement.setString(4, input.browserOrigin());
                            statement.setString(5, input.browserCookieHash());
                            statement.setString(6, input.bootstrap());
                            statement.setString(7, input.newCookieHash());
                            statement.setString(8, input.proc());
                            statement.setString(9, inputJson);
                            statement.setString(10, input.byUser());
                            statement.registerOutParameter(11, Types.OTHER);
                            statement.setString(12, input.clientIp());
                            long databaseStart = System.nanoTime();
                            try { statement.execute(); }
                            finally { if (timings != null) timings.put("db_call", (System.nanoTime() - databaseStart) / 1_000_000.0); }
                            Object out = statement.getObject(11);
                            long decodeStart = System.nanoTime();
                            var phase = out == null ? new PgHookProtocol.Terminal(Map.of("ok", 0, "er", "Error while runtime DB call")) : PgHookProtocol.decode(objectMapper, out.toString());
                            if (timings != null) timings.put("decode", (System.nanoTime() - decodeStart) / 1_000_000.0);
                            if (phase instanceof PgHookProtocol.HttpHook) {
                                if (!java.util.List.of("view", "custom_trigger").contains(input.proc())) throw new IllegalStateException("Atomic runtime boundary cannot yield");
                                return phase;
                            }
                            var response = publication.withVersion(((PgHookProtocol.Terminal) phase).value());
                            if (init && publication.bundleId() != null && PgResponse.successful(response)) response.put("jsUid", publication.bundleId().toString());
                            return new PgHookProtocol.Terminal(response);
                        } catch (SQLException | RuntimeException | Error error) {
                            journalPrimary = error;
                            throw error;
                        } finally { journal.drain(journalSource, statement, journalPrimary); }
                    }
                } finally {
                    long unlockStart = System.nanoTime();
                    try { ConfigurationVersion.unlock(connection, entryPoint.getSchema().getId()); }
                    finally { if (timings != null) timings.put("unlock", (System.nanoTime() - unlockStart) / 1_000_000.0); }
                }
            } catch (SQLException | RuntimeException | Error primary) {
                journal.callFailed(journalSource, requestMode.toString(), input.proc(), "runtime", primary);
                throw primary;
            }
        });
    }

    private PgHookProtocol.Phase hookPhase(PgRequest input, EntityRootEntryPoint entry, String inputJson,
                                          PgHookProtocol.HttpHook hook, PgHookProtocol.HttpResult result, boolean claim) {
        return jdbcTemplate.execute((ConnectionCallback<PgHookProtocol.Phase>) connection -> {
            if (!connection.getAutoCommit()) throw new IllegalStateException("Continuation requires a committed phase");
            var journalSource = journal.prepare(connection, entry.getSchema().getId());
            try {
                boolean present = ConfigurationVersion.selectAndLock(connection, entry.getSchema());
                try {
                    var publication = ConfigurationVersion.readSelected(connection, entry.getId(), input.production(), present);
                    if (!publication.accepts(input.pgVersion(), input.deployVersion())) return new PgHookProtocol.Terminal(publication.refusal());
                    try (var statement = connection.prepareCall("CALL a_call_runtime_hook(?,?::smallint,?,?,?,?,?,?,?,?::jsonb,?,?,?::inet)")) {
                        Throwable journalPrimary = null;
                        try {
                            statement.setString(1, entry.getRequestMode().toString()); statement.setByte(2, entry.getSiteId());
                            statement.setInt(3, entry.getId()); statement.setString(4, input.browserOrigin()); statement.setString(5, input.browserCookieHash());
                            statement.setString(6, input.proc()); statement.setString(7, inputJson); statement.setString(8, input.byUser());
                            statement.setObject(9, hook.hookId()); statement.setString(10, result == null ? null : objectMapper.writeValueAsString(result));
                            statement.setBoolean(11, claim); statement.registerOutParameter(12, Types.OTHER);
                            statement.setString(13, input.clientIp()); statement.execute();
                            var phase = PgHookProtocol.decode(objectMapper, statement.getObject(12).toString());
                            return phase instanceof PgHookProtocol.Terminal terminal ? new PgHookProtocol.Terminal(publication.withVersion(terminal.value())) : phase;
                        } catch (SQLException | RuntimeException | Error error) {
                            journalPrimary = error;
                            throw error;
                        } finally { journal.drain(journalSource, statement, journalPrimary); }
                    }
                } finally { ConfigurationVersion.unlock(connection, entry.getSchema().getId()); }
            } catch (SQLException | RuntimeException | Error primary) {
                journal.callFailed(journalSource, entry.getRequestMode().toString(), input.proc(), "hook", primary);
                throw primary;
            }
        });
    }
}
