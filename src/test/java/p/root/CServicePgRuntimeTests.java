package p.root;

import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.provider.EnumSource;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.jdbc.core.ConnectionCallback;
import org.springframework.jdbc.core.JdbcTemplate;
import tools.jackson.databind.ObjectMapper;

import java.sql.CallableStatement;
import java.sql.Connection;
import java.sql.SQLException;
import java.sql.PreparedStatement;
import java.sql.Statement;
import java.sql.ResultSet;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicBoolean;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

class CServicePgRuntimeTests {
    @org.junit.jupiter.api.io.TempDir java.nio.file.Path journalRoot;
    @ParameterizedTest
    @CsvSource({"5410,corp,false", "5420,www,false", "5410,corp,true", "5420,www,true", "4420,www,true"})
    @SuppressWarnings({"rawtypes", "unchecked"})
    void trustedHookCompletionPreservesAdmissionAndWholeFinalEnvelope(int id, String mode, boolean production) throws Exception {
        var mapper = new ObjectMapper(); var jdbc = mock(JdbcTemplate.class);
        var connection = mock(Connection.class); var start = mock(CallableStatement.class);
        var claim = mock(CallableStatement.class); var complete = mock(CallableStatement.class);
        var receipt = mock(CallableStatement.class);
        when(connection.getAutoCommit()).thenReturn(true);
        when(connection.prepareCall("CALL a_call_runtime(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, false, false, ?::inet)")).thenReturn(start);
        when(connection.prepareCall("CALL a_call_runtime_hook(?,?::smallint,?,?,?,?,?,?,?,?::jsonb,?,?,?::inet)")).thenReturn(claim,complete);
        when(start.getObject(11)).thenReturn(PgHookProtocolTests.request());
        when(connection.prepareCall("CALL a_hook_record_receipt(?,?,?::jsonb,?)")).thenReturn(receipt);
        when(receipt.getObject(4)).thenReturn("{\"ok\":1,\"first_receipt\":true}");
        when(claim.getObject(12)).thenReturn("{\"ok\":1,\"claimed\":true,\"receipt_token\":\"bfae4e45-af0d-4e08-8a63-fab4b00823b7\"}");
        when(complete.getObject(12)).thenReturn("{\"ok\":1,\"data\":{\"2\":4},\"future_payload\":[null,true]}");
        doAnswer(i -> ((ConnectionCallback)i.getArgument(0)).doInConnection(connection)).when(jdbc).execute(any(ConnectionCallback.class));
        var schema = new EntitySchema(); schema.setId("independent_fixture"); var entry = new EntityRootEntryPoint();
        entry.setId(id); entry.setSiteId((byte)1); entry.setSchema(schema); entry.setRequestMode(Enums.RequestMode.valueOf(mode));
        var publication = new ConfigurationVersion.State("3","4","3",java.util.UUID.randomUUID(),production);
        var http = mock(PgHttpHookExecutor.class);
        var raw = new PgHookProtocol.HttpResult("response",503,java.util.List.of(new PgHookProtocol.Header("Content-Type","application/octet-stream")),"AP8=",10);
        when(http.execute(any(),any())).thenReturn(raw);
        var service = new CServicePgRuntime(jdbc,mapper,mock(BrowserSessionService.class),mock(BlobImageProcessor.class),null,new PgHookRunner(http), org.mockito.Mockito.mock(p.root.EventJournal.class));
        var body = Map.of("trigger_id",1,"value",Map.of("input","fixture"));
        var request = new PgRequest("custom_trigger",body,production,"3","4",false,"","bound-cookie","https://fixture.example","","2@localhost","198.51.100.42");
        try (var versions = mockStatic(ConfigurationVersion.class)) {
            versions.when(() -> ConfigurationVersion.selectAndLock(connection,schema)).thenReturn(true);
            versions.when(() -> ConfigurationVersion.readSelected(connection,id,production,true)).thenReturn(publication);
            var result = service.call(request,entry);
            assertThat(result.get("ok")).isEqualTo(1); assertThat(result).containsKeys("data","future_payload","configuration_version");
            assertThat(result.get("future_payload")).isEqualTo(java.util.Arrays.asList(null,true));
            verify(jdbc,times(4)).execute(any(ConnectionCallback.class)); verify(http,times(1)).execute(any(),any());
            verify(start).setString(12,"198.51.100.42");
            for (var statement : java.util.List.of(claim,complete)) {
                verify(statement).setString(13,"198.51.100.42");
                verify(statement).setString(1,mode); verify(statement).setByte(2,(byte)1); verify(statement).setInt(3,id);
                verify(statement).setString(4,request.browserOrigin()); verify(statement).setString(5,"bound-cookie");
                verify(statement).setString(6,"custom_trigger"); verify(statement).setString(7,mapper.writeValueAsString(body));
                verify(statement).setString(8,"2@localhost"); verify(statement).setObject(9,((PgHookProtocol.HttpHook)PgHookProtocol.decode(mapper,PgHookProtocolTests.request())).hookId());
            }
            verify(claim).setBoolean(11,true); verify(claim).setString(10,null);
            verify(complete).setBoolean(11,false); verify(complete).setString(10,mapper.writeValueAsString(raw));
            verify(receipt).setString(3,mapper.writeValueAsString(raw));
            versions.verify(() -> ConfigurationVersion.unlock(connection,"independent_fixture"),times(4));
        }
    }
    @ParameterizedTest
    @CsvSource({"view,stale", "custom_trigger,stale", "view,missing", "custom_trigger,missing", "view,unready", "custom_trigger,unready"})
    @SuppressWarnings({"rawtypes", "unchecked"})
    void deployedHookOperationsCheckPublicationBeforeSqlOrHttpAndAlwaysUnlock(String operation, String scenario) throws Exception {
        var jdbc=mock(JdbcTemplate.class); var connection=mock(Connection.class); when(connection.getAutoCommit()).thenReturn(true);
        doAnswer(i -> ((ConnectionCallback)i.getArgument(0)).doInConnection(connection)).when(jdbc).execute(any(ConnectionCallback.class));
        var schema=new EntitySchema(); schema.setId("independent_fixture"); var entry=new EntityRootEntryPoint();
        entry.setId(4420); entry.setSiteId((byte)1); entry.setSchema(schema); entry.setRequestMode(Enums.RequestMode.www);
        var http=mock(PgHttpHookExecutor.class);
        var service=new CServicePgRuntime(jdbc,new ObjectMapper(),mock(BrowserSessionService.class),mock(BlobImageProcessor.class),null,new PgHookRunner(http), org.mockito.Mockito.mock(p.root.EventJournal.class));
        var publication=new ConfigurationVersion.State("3","4",scenario.equals("unready")?"2":"3",java.util.UUID.randomUUID(),true);
        var request=new PgRequest(operation,Map.of(),true,scenario.equals("missing")?null:"2","4","bound-cookie","https://fixture.example");
        try (var versions=mockStatic(ConfigurationVersion.class)) {
            versions.when(() -> ConfigurationVersion.selectAndLock(connection,schema)).thenReturn(true);
            versions.when(() -> ConfigurationVersion.readSelected(connection,4420,true,true)).thenReturn(publication);
            var result=service.call(request,entry);
            assertThat(result.get("ok")).isEqualTo(0);
            assertThat(result.get("code")).isEqualTo(scenario.equals("unready")?"configuration_updating":"configuration_changed");
            verify(connection,never()).prepareCall(anyString()); verifyNoInteractions(http);
            versions.verify(() -> ConfigurationVersion.unlock(connection,"independent_fixture"));
        }
    }
    @ParameterizedTest
    @ValueSource(strings = {
            "{\"ok\":1,\"data\":{\"2\":{\"-1\":\"00000000-0000-0000-0000-000000020a30\"}},\"refs\":[{\"-1\":\"00000000-0000-0000-0000-000000020a2c\",\"-2\":\"Harbor Supply Partners\",\"-16\":0}],\"msg\":[\"i:Saved\"],\"future_payload\":{\"items\":[1,null,2.50]}}",
            "{\"ok\":0,\"data\":{\"2\":7},\"refs\":[{\"-1\":\"00000000-0000-0000-0000-000000020a2c\"}],\"msg\":[\"e:Refused\"],\"code\":\"application_refusal\",\"future_payload\":{\"retry\":false}}",
            "{\"ok\":0,\"er\":\"Admission refused\",\"future_payload\":null}",
            "{\"ok\":1,\"data\":{\"2\":0}}",
            "{\"ok\":1.9,\"data\":null,\"msg\":[],\"future_payload\":[true,false]}"
    })
    @SuppressWarnings({"rawtypes", "unchecked"})
    void browserCallsPassWholePostgresEnvelopeWithOnlyPublicationVersion(String envelope) throws Exception {
        for (var procedure : new String[]{"custom_trigger", "view", "save_obj"}) {
        var mapper = new ObjectMapper();
        var jdbc = mock(JdbcTemplate.class);
        var connection = mock(Connection.class);
        var dispatch = mock(CallableStatement.class);
        when(connection.getAutoCommit()).thenReturn(true);
        when(connection.prepareCall("CALL a_call_runtime(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, false, false, ?::inet)")).thenReturn(dispatch);
        when(dispatch.getObject(11)).thenReturn(envelope);
        doAnswer(invocation -> ((ConnectionCallback) invocation.getArgument(0)).doInConnection(connection))
                .when(jdbc).execute(any(ConnectionCallback.class));
        var schema = mock(EntitySchema.class);
        when(schema.getId()).thenReturn("fixture_a");
        var entry = new EntityRootEntryPoint();
        entry.setId(5410); entry.setSiteId((byte) 1); entry.setRequestMode(Enums.RequestMode.dev); entry.setSchema(schema);
        var publication = new ConfigurationVersion.State("3", "4", "3", java.util.UUID.randomUUID(), false);
        try (var versions = mockStatic(ConfigurationVersion.class)) {
            versions.when(() -> ConfigurationVersion.selectAndLock(connection, schema)).thenReturn(true);
            versions.when(() -> ConfigurationVersion.readSelected(connection, 5410, false, true)).thenReturn(publication);
            var service = new CServicePgRuntime(jdbc, mapper, mock(BrowserSessionService.class),
                    mock(BlobImageProcessor.class), mock(BlobDownloadSpool.class), org.mockito.Mockito.mock(p.root.EventJournal.class));
            var timings = new java.util.LinkedHashMap<String, Double>();
            var response = service.callForBrowser(new PgRequest(procedure, Map.of("trigger_id", 2660)), entry, timings);
            var postgres = PgResponse.read(mapper, envelope);
            var expected = new java.util.LinkedHashMap<String, Object>(postgres);
            expected.put("configuration_version", publication.json());
            assertThat(response).isEqualTo(expected);
            assertThat(timings).containsOnlyKeys("pool", "admission", "db_call", "decode", "unlock");
            assertThat(timings.values()).allMatch(value -> value >= 0 && Double.isFinite(value));
            verify(dispatch).execute();
            verify(dispatch).setString(8, procedure);
            versions.verify(() -> ConfigurationVersion.unlock(connection, "fixture_a"));
            verify(connection, never()).setAutoCommit(anyBoolean());
            verify(connection, never()).commit();
            verify(connection, never()).rollback();
        }
        }
    }

    @ParameterizedTest
    @ValueSource(strings={"admission", "last-field", "variant", "output-mime"})
    @SuppressWarnings({"rawtypes", "unchecked"})
    void refusedAdmissionOrWholePlanNeverReadsUploadOrDecodesEarlierImage(String scenario) throws Exception {
        var jdbc=mock(JdbcTemplate.class);var connection=mock(Connection.class);var admission=mock(CallableStatement.class);
        var sessions=mock(BrowserSessionService.class);var processor=mock(BlobImageProcessor.class);
        var file=mock(org.springframework.web.multipart.MultipartFile.class);var files=new LinkedMultiValueMap<String,org.springframework.web.multipart.MultipartFile>();files.add("5",file);
        when(file.getSize()).thenReturn(42L);when(connection.getAutoCommit()).thenReturn(true);
        when(sessions.authenticate(any(),any(),any(),any())).thenReturn(java.util.UUID.randomUUID());
        when(connection.prepareCall("CALL a_admit_blob_write(?, ?, ?, ?, ?, ?, ?, ?)")).thenReturn(admission);
        when(admission.getObject(8)).thenReturn(scenario.equals("admission")?"{\"ok\":0,\"msg\":[\"e:Admission refused\"]}":"{\"ok\":1}");
        var first=mock(PreparedStatement.class);var firstRows=mock(ResultSet.class);when(first.executeQuery()).thenReturn(firstRows);
        when(firstRows.next()).thenReturn(true);when(firstRows.getInt("image_role")).thenReturn(1);when(firstRows.getInt("max_length")).thenReturn(100);
        var last=mock(PreparedStatement.class);var lastRows=mock(ResultSet.class);when(last.executeQuery()).thenReturn(lastRows);when(lastRows.next()).thenReturn(scenario.equals("output-mime"));
        var variants=mock(PreparedStatement.class);var variantRows=mock(ResultSet.class);when(variants.executeQuery()).thenReturn(variantRows);
        when(variantRows.next()).thenReturn(scenario.equals("variant"),false);when(variantRows.getInt("field_id")).thenReturn(9);
        var mime=mock(PreparedStatement.class);var mimeRows=mock(ResultSet.class);when(mime.executeQuery()).thenReturn(mimeRows);when(mimeRows.next()).thenReturn(true);
        var encoderMime=mock(PreparedStatement.class);var encoderRows=mock(ResultSet.class);when(encoderMime.executeQuery()).thenReturn(encoderRows);when(encoderRows.next()).thenReturn(false);
        var policies=new AtomicInteger();
        when(connection.prepareStatement(anyString())).thenAnswer(invocation -> {
            String sql=invocation.getArgument(0);
            if(sql.contains("SELECT p.max_length"))return policies.getAndIncrement()==0?first:last;
            if(sql.contains("SELECT tf.field_id"))return variants;
            if(sql.contains("SELECT 1 FROM sys_mime_type"))return mime;
            if(sql.contains("SELECT \"ref$\"::pg_catalog.uuid FROM sys_mime_type"))return encoderMime;
            throw new AssertionError("Unexpected staging or write SQL: "+sql);
        });
        doAnswer(invocation -> ((ConnectionCallback)invocation.getArgument(0)).doInConnection(connection)).when(jdbc).execute(any(ConnectionCallback.class));
        var entry=new EntityRootEntryPoint();entry.setId(5110);entry.setSiteId((byte)1);entry.setRequestMode(Enums.RequestMode.dev);entry.setSchema(mock(EntitySchema.class));
        var publication=new ConfigurationVersion.State("3","4","3",java.util.UUID.randomUUID(),true);
        try(var versions=mockStatic(ConfigurationVersion.class)){
            versions.when(() -> ConfigurationVersion.read(connection,5110,true)).thenReturn(publication);
            var service=new CServicePgRuntime(jdbc,new ObjectMapper(),sessions,processor,null, org.mockito.Mockito.mock(p.root.EventJournal.class));
            var response=service.saveWithBlobs(entry,"cookie","http://localhost:5111","{\"1\":\"10000000-0000-0000-0000-000000000001\"}",
                    "[{\"field_id\":5,\"clear\":false,\"mime\":\"10000000-0000-0000-0000-000000000002\"},{\"field_id\":6,\"clear\":true}]",files,true,"3","4",null);
            assertThat(PgResponse.successful(response)).isFalse();verify(file,never()).getBytes();verifyNoInteractions(processor);
            verify(connection,never()).createStatement();verify(connection,never()).prepareCall("CALL a_finish_blob_write(?, ?)");verify(connection,never()).commit();
            if(scenario.equals("admission")){verify(connection,never()).prepareStatement(anyString());assertThat(response.get("msg").toString()).contains("Admission refused");}
        }
    }
    @ParameterizedTest
    @EnumSource(value = Enums.RequestMode.class, names = {"dev", "corp", "www"})
    void multipartSaveUsesCommonDispatchAndCommitsOnlySuccess(Enums.RequestMode mode) throws Exception {
        checkMultipartTransaction(mode, true);
        checkMultipartTransaction(mode, false);
    }

    @SuppressWarnings({"rawtypes", "unchecked"})
    private void checkMultipartTransaction(Enums.RequestMode mode, boolean successful) throws Exception {
        checkMultipartTransaction(mode, successful ? "{\"ok\":1}" : "{\"ok\":0,\"msg\":[\"e:Denied\"]}", successful);
    }

    @ParameterizedTest
    @ValueSource(strings = {"1.9", "1.000000000000000000001", "4294967297"})
    void multipartSaveRollsBackNonOneWireEnvelope(String ok) throws Exception {
        checkMultipartTransaction(Enums.RequestMode.dev, "{\"ok\":" + ok + "}", false);
    }

    @SuppressWarnings({"rawtypes", "unchecked"})
    private void checkMultipartTransaction(Enums.RequestMode mode, String envelope, boolean successful) throws Exception {
        checkMultipartTransaction(mode,envelope,successful,false);
    }

    @Test void failedFinalJournalAppendCannotRepeatOrRollbackCommittedMultipartWrite() throws Exception {
        checkMultipartTransaction(Enums.RequestMode.dev,"{\"ok\":1}",true,true);
    }

    @SuppressWarnings({"rawtypes", "unchecked"})
    private void checkMultipartTransaction(Enums.RequestMode mode, String envelope, boolean successful, boolean failJournal) throws Exception {
        var jdbc = mock(JdbcTemplate.class);
        var connection = mock(Connection.class);
        var dispatch = mock(CallableStatement.class);
        var staging = mock(Statement.class);
        var insert = mock(PreparedStatement.class);
        var policy = mock(PreparedStatement.class);
        var policyRows = mock(ResultSet.class);
        var userContext = mock(CallableStatement.class);
        var browserSessions = mock(BrowserSessionService.class);
        var remaining = mock(ResultSet.class);
        var autoCommit = new AtomicBoolean(true);
        when(connection.getAutoCommit()).thenAnswer(invocation -> autoCommit.get());
        doAnswer(invocation -> { autoCommit.set(invocation.getArgument(0)); return null; })
                .when(connection).setAutoCommit(anyBoolean());
        when(connection.createStatement()).thenReturn(staging);
        when(connection.prepareStatement(anyString())).thenAnswer(invocation ->
                ((String) invocation.getArgument(0)).contains("SELECT p.max_length") ? policy : insert);
        when(connection.prepareCall("CALL a_finish_blob_write(?, ?)")).thenReturn(dispatch);
        when(connection.prepareCall("CALL a_admit_blob_write(?, ?, ?, ?, ?, ?, ?, ?)")).thenReturn(userContext);
        when(userContext.getObject(8)).thenReturn("{\"ok\":1}");
        when(browserSessions.authenticate(any(), any(), any(), any())).thenReturn(java.util.UUID.randomUUID());
        when(policy.executeQuery()).thenReturn(policyRows);
        when(policyRows.next()).thenReturn(true);
        when(policyRows.getInt("image_role")).thenReturn(0);
        when(policyRows.getInt("max_length")).thenReturn(67108864);
        when(staging.executeQuery("SELECT count(*) FROM pg_temp.a_blob_upload")).thenReturn(remaining);
        when(remaining.getInt(1)).thenReturn(0);
        when(dispatch.getObject(2)).thenReturn(envelope);
        doAnswer(invocation -> ((ConnectionCallback) invocation.getArgument(0)).doInConnection(connection))
                .when(jdbc).execute(any(ConnectionCallback.class));
        var entryPoint = new EntityRootEntryPoint();
        entryPoint.setId(5110);
        entryPoint.setSiteId((byte) 1);
        entryPoint.setRequestMode(mode);
        var schema=mock(EntitySchema.class);when(schema.getId()).thenReturn("fixture_a");entryPoint.setSchema(schema);
        var publication = new ConfigurationVersion.State("3", "4", "3", java.util.UUID.randomUUID(), true);
        var journal=mock(EventJournal.class);
        FileJournal.Source source=null;
        if(failJournal) {
            var identity=mock(Connection.class);var identityStatement=mock(Statement.class);var identityRow=mock(ResultSet.class);
            when(identity.createStatement()).thenReturn(identityStatement);when(identityStatement.executeQuery(anyString())).thenReturn(identityRow);
            when(identityRow.next()).thenReturn(true,false);when(identityRow.getLong(1)).thenReturn(8L);when(identityRow.getString(2)).thenReturn("42");
            var real=new EventJournal(journalRoot);source=real.prepare(identity,"fixture_a");journal=spy(real);
            doReturn(source).when(journal).prepare(connection,"fixture_a");
            var writers=(Map<FileJournal.Source,FileJournal>)org.springframework.test.util.ReflectionTestUtils.getField(journal,"writers");
            writers.get(source).close();
        }
        try (var versions = mockStatic(ConfigurationVersion.class)) {
            versions.when(() -> ConfigurationVersion.read(connection, 5110, true)).thenReturn(publication);
            var service = new CServicePgRuntime(jdbc, new ObjectMapper(), browserSessions, new BlobImageProcessor(), null, journal);
            var request = "{\"1\":\"10000000-0000-0000-0000-000000000001\"}";
            var response = service.saveWithBlobs(entryPoint, "cookie-hash", "http://localhost:5111", request,
                    "[{\"field_id\":5,\"clear\":true}]", new LinkedMultiValueMap<>(), true, "3", "4", "target@example.test");
            assertThat(PgResponse.successful(response)).isEqualTo(successful);
            assertThat(response.get("ok")).isEqualTo(PgResponse.read(new ObjectMapper(), envelope).get("ok"));
            verify(dispatch).setString(1, request);
            verify(dispatch).registerOutParameter(2, java.sql.Types.OTHER);
            verify(userContext).setString(1, mode.toString());
            verify(userContext).setByte(2, (byte) 1);
            verify(userContext).setString(4, "http://localhost:5111");
            verify(userContext).setString(5, "cookie-hash");
            verify(userContext).setString(6, request);
            verify(userContext).setString(7, "target@example.test");
            verify(userContext).registerOutParameter(8, java.sql.Types.OTHER);
            var order = inOrder(userContext, policy, staging, dispatch, connection, journal);
            order.verify(userContext).execute();
            order.verify(policy).executeQuery();
            order.verify(staging).execute(anyString());
            order.verify(dispatch).execute();
            if(successful) order.verify(connection).commit();
            order.verify(journal).outcome(source,mode.toString(),"save_obj","Blob.Save","blob-save",successful,null);
            verify(connection, times(successful ? 1 : 0)).commit();
            if (!successful) verify(connection, atLeastOnce()).rollback();
            assertThat(autoCommit.get()).isTrue();
            if(failJournal) {
                verify(dispatch,times(1)).execute();verify(userContext,times(1)).execute();
                verify(connection,times(1)).rollback(); // Existing cleanup, before the final append, unchanged.
                assertThatThrownBy(journal::close).isInstanceOf(SQLException.class).hasMessage("Event journal close incomplete");
                return;
            }
            clearInvocations(connection, dispatch);
            response = service.saveWithBlobs(entryPoint, "cookie-hash", "http://localhost:5111", request,
                    "[{\"field_id\":5,\"clear\":true}]", new LinkedMultiValueMap<>(), true, "2", "4", "target@example.test");
            assertThat(response.get("ok")).isEqualTo(0);
            assertThat(response.get("code")).isEqualTo("configuration_changed");
            verify(connection, never()).setAutoCommit(false);
            verify(dispatch, never()).execute();
        }
    }

    @ParameterizedTest
    @EnumSource(value = Enums.RequestMode.class, names = {"dev", "corp", "www"})
    void browserJdbcFailureRequiresAuthenticatedDebugPermission(Enums.RequestMode mode) throws Exception {
        for (var procedure : new String[]{"custom_trigger", "view", "save_obj"}) {
        for (boolean production : new boolean[]{false, true}) {
            checkBrowserJdbcFailure(procedure, mode, production, true, false, false);
            checkBrowserJdbcFailure(procedure, mode, production, false, false, false);
            checkBrowserJdbcFailure(procedure, mode, production, true, true, false);
            checkBrowserJdbcFailure(procedure, mode, production, true, false, true);
        }
        }
    }

    @SuppressWarnings({"rawtypes", "unchecked"})
    private void checkBrowserJdbcFailure(String procedure, Enums.RequestMode mode, boolean production,
                                               boolean debug, boolean permissionFailure, boolean nullPermission) throws Exception {
        var jdbc = mock(JdbcTemplate.class);
        var mapper = mock(ObjectMapper.class);
        var browserSessions = mock(BrowserSessionService.class);
        var connection = mock(Connection.class);
        var statement = mock(CallableStatement.class);
        var calls = new AtomicInteger();

        when(mapper.writeValueAsString(any())).thenReturn("{}");
        when(connection.getAutoCommit()).thenReturn(true);
        when(connection.prepareCall("CALL a_runtime_debug_allowed(?, ?, ?, ?, ?, ?, ?)")).thenReturn(statement);
        when(statement.getBoolean(7)).thenReturn(debug);
        when(statement.wasNull()).thenReturn(nullPermission);
        if (permissionFailure) when(statement.execute()).thenThrow(new SQLException("permission resolution failed"));
        doAnswer(invocation -> {
            if (calls.getAndIncrement() == 0) throw new RuntimeException(new SQLException("expected failure", "XX000"));
            return ((ConnectionCallback) invocation.getArgument(0)).doInConnection(connection);
        }).when(jdbc).execute(any(ConnectionCallback.class));

        var schema = mock(EntitySchema.class);
        var entryPoint = new EntityRootEntryPoint();
        entryPoint.setId(5110);
        entryPoint.setSiteId((byte) 1);
        entryPoint.setSchema(schema);
        entryPoint.setRequestMode(mode);

        var service = new CServicePgRuntime(jdbc, mapper, browserSessions, new BlobImageProcessor(), null, org.mockito.Mockito.mock(p.root.EventJournal.class));
        var response = service.callForBrowser(
                new PgRequest(procedure, Map.of(), production, null, null, "cookie-hash", "http://localhost:5111"),
                entryPoint
        );

        assertThat(response.get("ok")).isEqualTo(0);
        assertThat(response).containsOnlyKeys("ok", "msg");
        boolean allowed = debug && !permissionFailure && !nullPermission;
        assertThat((Iterable<String>) response.get("msg")).containsExactlyElementsOf(allowed
                ? java.util.List.of("e:Unknown DB Error", "d:SQL Error:XX000-expected failure")
                : java.util.List.of("e:Unknown DB Error"));
        verify(statement).registerOutParameter(7, java.sql.Types.BOOLEAN);
        verify(statement, times(permissionFailure ? 0 : 1)).getBoolean(7);
        verify(statement, never()).getBoolean(4);
        assertThat(calls).hasValue(2); // One failed runtime attempt and the existing permission lookup.
        verify(statement, times(1)).execute();
        verify(connection, never()).setAutoCommit(anyBoolean());
        verify(connection, never()).commit();
        verify(connection, never()).rollback();
    }

    @ParameterizedTest
    @CsvSource({"true,false,false","false,false,false","true,true,false","true,false,true"})
    @SuppressWarnings({"rawtypes","unchecked"})
    void browserContinuationUncertaintyUsesFixedMessageAndExistingDebugPermission(boolean debug,boolean permissionFailure,boolean nullPermission) throws Exception {
        var jdbc=mock(JdbcTemplate.class);var connection=mock(Connection.class);var permission=mock(CallableStatement.class);
        when(connection.getAutoCommit()).thenReturn(true);when(connection.prepareCall("CALL a_runtime_debug_allowed(?, ?, ?, ?, ?, ?, ?)")).thenReturn(permission);
        when(permission.getBoolean(7)).thenReturn(debug);when(permission.wasNull()).thenReturn(nullPermission);
        if(permissionFailure)when(permission.execute()).thenThrow(new SQLException("permission failure"));
        doAnswer(i->((ConnectionCallback)i.getArgument(0)).doInConnection(connection)).when(jdbc).execute(any(ConnectionCallback.class));
        var entry=new EntityRootEntryPoint();entry.setSchema(mock(EntitySchema.class));entry.setRequestMode(Enums.RequestMode.www);entry.setId(5110);entry.setSiteId((byte)1);
        var input=new PgRequest("custom_trigger",Map.of(),false,null,null,"cookie-hash","https://fixture.invalid");
        var primary=new SQLException("sensitive detail","XX901");var uncertain=new PgHookReceipt.UncertainContinuation(primary);
        var service=spy(new CServicePgRuntime(jdbc,new ObjectMapper(),mock(BrowserSessionService.class),new BlobImageProcessor(),null,mock(EventJournal.class)));
        doThrow(uncertain).when(service).call(same(input),same(entry),isNull());
        var output=service.callForBrowser(input,entry);
        assertThat(output).containsOnlyKeys("ok","code","msg");assertThat(output.get("ok")).isEqualTo(0);assertThat(output.get("code")).isEqualTo("hook_uncertain");
        boolean allowed=debug&&!permissionFailure&&!nullPermission;
        assertThat((Iterable<String>)output.get("msg")).containsExactlyElementsOf(allowed
                ?java.util.List.of("e:"+uncertain.getMessage(),"d:SQL Error:XX901-sensitive detail"):java.util.List.of("e:"+uncertain.getMessage()));
        assertThat(uncertain.getCause()).isSameAs(primary);assertThat(output).doesNotContainKeys("receipt_token","first_receipt","configuration_version");
        verify(jdbc,times(1)).execute(any(ConnectionCallback.class));verify(connection,never()).commit();verify(connection,never()).rollback();
    }

    @Test
    @SuppressWarnings({"rawtypes", "unchecked"})
    void internalCallKeepsTheOriginalExceptionWithoutBrowserPermissionLookup() throws Exception {
        var jdbc = mock(JdbcTemplate.class);
        var mapper = mock(ObjectMapper.class);
        when(mapper.writeValueAsString(any())).thenReturn("{}");
        var primary = new SQLException("internal failure", "XX001", 7);
        doAnswer(invocation -> { throw primary; }).when(jdbc).execute(any(ConnectionCallback.class));
        var schema = mock(EntitySchema.class);
        var entry = new EntityRootEntryPoint(); entry.setSchema(schema); entry.setRequestMode(Enums.RequestMode.www);
        var service = new CServicePgRuntime(jdbc, mapper, mock(BrowserSessionService.class), mock(BlobImageProcessor.class), null, org.mockito.Mockito.mock(p.root.EventJournal.class));
        assertThatThrownBy(() -> service.call(new PgRequest("view", Map.of()), entry)).isSameAs(primary);
        verify(jdbc, times(1)).execute(any(ConnectionCallback.class));
        verifyNoInteractions(schema);
    }
}
