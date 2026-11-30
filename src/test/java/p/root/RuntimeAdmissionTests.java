package p.root;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.jdbc.core.ConnectionCallback;
import org.springframework.jdbc.core.JdbcTemplate;
import tools.jackson.databind.ObjectMapper;

import java.sql.CallableStatement;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class RuntimeAdmissionTests {
    private record Fixture(CServicePgRuntime service, Connection connection, EntityRootEntryPoint entry,
                           PreparedStatement selection, PreparedStatement version, PreparedStatement unlock,
                           ResultSet selected, ResultSet publication, CallableStatement dispatch, UUID bundle) {}

    @SuppressWarnings({"rawtypes", "unchecked"})
    private Fixture fixture(Enums.RequestMode mode) throws Exception {
        var jdbc = mock(JdbcTemplate.class);
        var connection = mock(Connection.class);
        when(connection.getAutoCommit()).thenReturn(true);
        var selection = mock(PreparedStatement.class);
        var version = mock(PreparedStatement.class);
        var unlock = mock(PreparedStatement.class);
        var selected = mock(ResultSet.class);
        var publication = mock(ResultSet.class);
        when(selection.executeQuery()).thenReturn(selected);
        when(selected.next()).thenReturn(true);
        when(selected.getBoolean(1)).thenReturn(true);
        when(version.executeQuery()).thenReturn(publication);
        when(publication.next()).thenReturn(true);
        when(publication.getString(1)).thenReturn("3");
        when(publication.getString(2)).thenReturn("4");
        when(publication.getString(3)).thenReturn("3");
        var bundle = UUID.randomUUID();
        when(publication.getObject(4, UUID.class)).thenReturn(bundle);
        when(connection.prepareStatement(anyString())).thenAnswer(invocation -> {
            String sql = invocation.getArgument(0);
            if (sql.startsWith("WITH selected AS MATERIALIZED")) return selection;
            if (sql.startsWith("SELECT p.pg_version")) return version;
            if (sql.startsWith("SELECT pg_advisory_unlock_shared")) return unlock;
            throw new AssertionError("Unexpected admission exchange: " + sql);
        });
        var dispatch = mock(CallableStatement.class);
        when(connection.prepareCall(anyString())).thenReturn(dispatch);
        when(dispatch.getObject(11)).thenReturn("{\"ok\":1,\"rows\":[]}");
        doAnswer(invocation -> ((ConnectionCallback) invocation.getArgument(0)).doInConnection(connection))
                .when(jdbc).execute(any(ConnectionCallback.class));
        var schema = new EntitySchema(); schema.setId("fixture_a"); schema.setLocalNumber(4);
        var entry = new EntityRootEntryPoint(); entry.setId(4420); entry.setSiteId((byte) 1);
        entry.setSchema(schema); entry.setRequestMode(mode);
        return new Fixture(new CServicePgRuntime(jdbc, new ObjectMapper(), mock(BrowserSessionService.class),
                new BlobImageProcessor(), null, org.mockito.Mockito.mock(p.root.EventJournal.class)), connection, entry, selection, version, unlock,
                selected, publication, dispatch, bundle);
    }

    @ParameterizedTest
    @EnumSource(value = Enums.RequestMode.class, names = {"dev", "corp", "www"})
    void ordinaryCallKeepsPublicationPinnedWithFourExchanges(Enums.RequestMode mode) throws Exception {
        var f = fixture(mode);
        var timings = new LinkedHashMap<String, Double>();
        var input = new PgRequest("view", Map.of(), true, "3", "4", "cookie", "https://fixture.example.test");
        var response = f.service.call(input, f.entry, timings);
        assertThat(PgResponse.successful(response)).isTrue();
        assertThat(response.get("configuration_version")).isEqualTo(
                Map.of("pg_version", "3", "deploy_version", "4", "ready", true, "enforced", true));
        var order = inOrder(f.selection, f.version, f.dispatch, f.unlock);
        order.verify(f.selection).executeQuery();
        order.verify(f.version).executeQuery();
        order.verify(f.dispatch).execute();
        order.verify(f.unlock).execute();
        verify(f.connection, times(3)).prepareStatement(anyString());
        verify(f.connection, times(1)).prepareCall(anyString());
        verify(f.connection, never()).createStatement();
        var journal=(EventJournal)org.springframework.test.util.ReflectionTestUtils.getField(f.service,"journal");
        var logging=inOrder(journal,f.dispatch);
        logging.verify(journal).prepare(f.connection,"fixture_a");logging.verify(f.dispatch).execute();
        logging.verify(journal).drain(null,f.dispatch,null);
        logging.verify(f.dispatch).close();
        assertThat(timings).containsOnlyKeys("pool", "admission", "db_call", "decode", "unlock");
        assertThat(timings.values()).allMatch(value -> value >= 0 && Double.isFinite(value));
    }

    @ParameterizedTest @ValueSource(strings={"prepare","bind","execute","decode","close"})
    void failedRuntimeRetainsPrimaryWhileDrainRunsBeforeCloseAndPublicationUnlock(String stage) throws Exception {
        var f=fixture(Enums.RequestMode.dev);var primary=new SQLException("original runtime failure","23505");
        if(stage.equals("prepare")) when(f.connection.prepareCall(anyString())).thenThrow(primary);
        if(stage.equals("bind")) doThrow(primary).when(f.dispatch).setString(1,"dev");
        if(stage.equals("execute")) when(f.dispatch.execute()).thenThrow(primary);
        if(stage.equals("decode")) when(f.dispatch.getObject(11)).thenThrow(primary);
        if(stage.equals("close")) doThrow(primary).when(f.dispatch).close();
        var thrown=catchThrowable(()->f.service.call(new PgRequest("view",Map.of(),true,"3","4","cookie","https://fixture.example.test"),f.entry));
        assertThat(thrown).isSameAs(primary);
        var journal=(EventJournal)org.springframework.test.util.ReflectionTestUtils.getField(f.service,"journal");
        var order=inOrder(f.dispatch,journal,f.unlock);
        if(!stage.equals("prepare")) {
            if(!stage.equals("bind")) order.verify(f.dispatch).execute();
            order.verify(journal).drain(null,f.dispatch,stage.equals("close")?null:primary);order.verify(f.dispatch).close();
        }
        order.verify(f.unlock).execute();order.verify(journal).callFailed(null,"dev","view","runtime",primary);
        verify(journal,times(1)).callFailed(null,"dev","view","runtime",primary);
        verify(f.dispatch,times(stage.equals("prepare")||stage.equals("bind")?0:1)).execute();
        verify(f.connection,never()).commit();verify(f.connection,never()).rollback();
    }

    @Test void webSocketPhaseUsesTheSameJournalBoundaryWithoutYieldingHttp() throws Exception {
        var f=fixture(Enums.RequestMode.www);
        var response=f.service.webSocketPhase(new PgRequest("web_socket",Map.of(),true,"3","4","cookie","https://fixture.example.test"),f.entry);
        assertThat(response).containsEntry("ok",1).containsKey("configuration_version");
        var journal=(EventJournal)org.springframework.test.util.ReflectionTestUtils.getField(f.service,"journal");
        verify(f.connection).prepareCall("CALL a_call_runtime(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, false, true, ?::inet)");
        var order=inOrder(f.dispatch,journal);order.verify(f.dispatch).execute();
        order.verify(journal).drain(null,f.dispatch,null);order.verify(f.dispatch).close();
        verify(f.connection,never()).commit();verify(f.connection,never()).rollback();
    }

    @ParameterizedTest
    @ValueSource(strings = {"stale", "missing-relations", "unready", "version-failure", "dispatch-failure"})
    void refusalAndFailureAlwaysReleasePublication(String scenario) throws Exception {
        var f = fixture(Enums.RequestMode.www);
        if (scenario.equals("missing-relations")) when(f.selected.getBoolean(1)).thenReturn(false);
        if (scenario.equals("unready")) when(f.publication.getString(3)).thenReturn("2");
        if (scenario.equals("version-failure")) when(f.version.executeQuery()).thenThrow(new SQLException("version failed"));
        if (scenario.equals("dispatch-failure")) when(f.dispatch.execute()).thenThrow(new SQLException("dispatch failed"));
        var input = new PgRequest("view", Map.of(), true, scenario.equals("stale") ? "2" : "3", "4", "cookie", "https://fixture.example.test");
        if (scenario.endsWith("failure")) assertThatThrownBy(() -> f.service.call(input, f.entry)).isInstanceOf(SQLException.class);
        else {
            var response = f.service.call(input, f.entry);
            assertThat(response.get("ok")).isEqualTo(0);
            assertThat(response.get("code")).isEqualTo(scenario.equals("stale") ? "configuration_changed" : "configuration_updating");
        }
        verify(f.unlock).execute();
        if (!scenario.equals("dispatch-failure")) verifyNoInteractions(f.dispatch);
        if (scenario.equals("missing-relations")) verifyNoInteractions(f.version);
    }

    @Test
    void initReturnsBundleOnlyAfterReadyPublicationAndSuccessfulDispatch() throws Exception {
        var f = fixture(Enums.RequestMode.www);
        var input = new PgRequest("init", Map.of(), true, null, null, true, "", "cookie", "https://fixture.example.test", "");
        assertThat(f.service.call(input, f.entry).get("jsUid")).isEqualTo(f.bundle.toString());
        when(f.dispatch.getObject(11)).thenReturn("{\"ok\":0,\"msg\":[\"e:Denied\"]}");
        assertThat(f.service.call(input, f.entry)).doesNotContainKey("jsUid");
        verify(f.unlock, times(2)).execute();
    }

    @Test
    void missingOrInvalidSchemaCannotDispatchAgainstPreviousSearchPath() throws Exception {
        var f = fixture(Enums.RequestMode.www);
        when(f.selected.next()).thenReturn(false);
        assertThatThrownBy(() -> f.service.call(new PgRequest("view", Map.of()), f.entry))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("schema does not exist");
        verifyNoInteractions(f.version, f.dispatch, f.unlock);
        clearInvocations(f.connection, f.selection);
        f.entry.getSchema().setId("pg_catalog");
        assertThatThrownBy(() -> f.service.call(new PgRequest("view", Map.of()), f.entry))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("Invalid configuration schema");
        verify(f.connection, never()).prepareStatement(anyString());
    }

    @Test
    void selectionFailureCleansUpPossibleServerLockAndPreservesOriginalError() throws Exception {
        var f = fixture(Enums.RequestMode.www);
        var error = new SQLException("response failed");
        when(f.selection.executeQuery()).thenThrow(error);
        doThrow(new SQLException("cleanup failed")).when(f.unlock).execute();
        assertThatThrownBy(() -> ConfigurationVersion.selectAndLock(f.connection, f.entry.getSchema()))
                .isSameAs(error).satisfies(failure -> assertThat(failure.getSuppressed()).hasSize(1));
        verify(f.unlock).execute();
        verifyNoInteractions(f.version, f.dispatch);
    }

    @Test
    @SuppressWarnings("unchecked")
    void controllerReportsTimingsOnFailureWithoutRequestDetails() {
        var service = mock(CServicePgRuntime.class);
        var request = mock(jakarta.servlet.http.HttpServletRequest.class);
        when(request.getRemoteAddr()).thenReturn("192.0.2.10");
        var response = mock(jakarta.servlet.http.HttpServletResponse.class);
        when(service.callForBrowser(any(), any(), any())).thenAnswer(invocation -> {
            Map<String, Double> timings = invocation.getArgument(2);
            timings.put("pool", 1.25); timings.put("admission", 2.5);
            throw new IllegalStateException("failed");
        });
        assertThatThrownBy(() -> new ControllerRuntimeApi(service, tools.jackson.databind.json.JsonMapper.builder().build()).call(new EntityRootEntryPoint(),
                Map.of("query", "private"), "view", true, "secret", "https://fixture.example.test", "3", "4", request, response))
                .isInstanceOf(IllegalStateException.class);
        verify(response).setHeader("Server-Timing", "pool;dur=1.250, admission;dur=2.500");
    }

    @ParameterizedTest
    @CsvSource({"custom_trigger,0", "custom_trigger,1", "view,0", "view,1", "save_obj,0", "save_obj,1"})
    @SuppressWarnings("unchecked")
    void controllerReportsBrowserTimingsAndKeepsPostgresEnvelope(String procedure, int ok) {
        var service = mock(CServicePgRuntime.class);
        var request = mock(jakarta.servlet.http.HttpServletRequest.class);
        when(request.getRemoteAddr()).thenReturn("192.0.2.10");
        var response = mock(jakarta.servlet.http.HttpServletResponse.class);
        var envelope = Map.of("ok", ok, "refs", java.util.List.of(Map.of("-1", "reference")),
                "future_payload", Map.of("value", 7));
        when(service.callForBrowser(any(), any(), any())).thenAnswer(invocation -> {
            Map<String, Double> timings = invocation.getArgument(2);
            timings.put("pool", 1.25); timings.put("db_call", 25.5);
            return envelope;
        });
        var actual = new ControllerRuntimeApi(service, tools.jackson.databind.json.JsonMapper.builder().build()).call(new EntityRootEntryPoint(),
                Map.of("trigger_id", 2660), procedure, true, "secret", "https://fixture.example.test",
                "3", "4", request, response);
        assertThat(actual).isSameAs(envelope);
        verify(response).setHeader("Server-Timing", "pool;dur=1.250, db_call;dur=25.500");
        verify(service, times(1)).callForBrowser(any(), any(), any());
        verify(service, never()).call(any(), any(), any());
    }

    @Test void dbaUrlSubstitutionIsRefusedInsteadOfSilentlyRunningAsTheAdministrator() {
        var dba = mock(CServicePgDba.class); var controller = new ControllerDbaApi(dba);
        var schema = new EntitySchema(); schema.setId("empty");
        var entry = new EntityRootEntryPoint(); entry.setSchema(schema); entry.setRequestMode(Enums.RequestMode.dba);
        for (var user : java.util.List.of(" ", "1@localhost", "self")) {
            var request = new org.springframework.mock.web.MockHttpServletRequest(); request.setParameter("by_user", user);
            var response = (Map<?, ?>) controller.call(entry, Map.of(), "save", "cookie", "origin", request);
            assertThat(response.get("ok")).isEqualTo(0);
        }
        verifyNoInteractions(dba);
        when(dba.call(any(), eq(entry))).thenReturn(Map.of("ok", 1));
        for (var user : java.util.Arrays.asList(null, "")) {
            var request = new org.springframework.mock.web.MockHttpServletRequest(); if (user != null) request.setParameter("by_user", user);
            assertThat(((Map<?, ?>) controller.call(entry, Map.of("input", 1), "save", "cookie", "origin", request)).get("ok")).isEqualTo(1);
        }
        verify(dba, times(2)).call(argThat(input -> "save".equals(input.proc()) && input.byUser().isEmpty()
                && "cookie".equals(input.browserCookieHash()) && "origin".equals(input.browserOrigin())), eq(entry));
    }

    @Test void dbaAndRuntimeUseTheSameFirstRepeatedRequestedUserValue() throws Exception {
        // Same contract as requestedUserFromUrl$ and the servlet-based auth/runtime/Blob/WebSocket inputs.
        // Empty first value means ordinary mode; later duplicates do not select a different identity.
        for (var values : java.util.List.of(new String[]{"", ""}, new String[]{"", "requested"},
                new String[]{"requested", ""}, new String[]{" ", ""}, new String[]{"", " "},
                new String[]{"first", "second"})) {
            var dba = mock(CServicePgDba.class); var runtime = mock(CServicePgRuntime.class);
            var entry = new EntityRootEntryPoint(); entry.setRequestMode(Enums.RequestMode.dba);
            when(dba.call(any(), eq(entry))).thenReturn(Map.of("ok", 1));
            when(runtime.callForBrowser(any(), eq(entry), any())).thenReturn(Map.of("ok", 1));
            var mapper = tools.jackson.databind.json.JsonMapper.builder().build();
            var mvc = org.springframework.test.web.servlet.setup.MockMvcBuilders.standaloneSetup(
                    new ControllerDbaApi(dba), new ControllerRuntimeApi(runtime, mapper)).build();
            var result = mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post("/api/dba/save")
                    .queryParam("by_user", values).requestAttr("entryPoint", entry)
                    .requestAttr("browserCookieHash", "cookie").requestAttr("browserOrigin", "origin")
                    .contentType(org.springframework.http.MediaType.APPLICATION_JSON).content("{}"))
                    .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.status().isOk()).andReturn();
            var response = mapper.readValue(result.getResponse().getContentAsString(), Map.class);
            assertThat(response.get("ok")).isEqualTo(values[0].isEmpty() ? 1 : 0);
            if (values[0].isEmpty()) verify(dba).call(argThat(input -> input.byUser().isEmpty()
                    && "save".equals(input.proc()) && "cookie".equals(input.browserCookieHash())), eq(entry));
            else verifyNoInteractions(dba);
            mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post("/api/runtime/view")
                    .queryParam("by_user", values).requestAttr("entryPoint", entry).requestAttr("productionRuntime", true)
                    .requestAttr("browserCookieHash", "cookie").requestAttr("browserOrigin", "origin")
                    .contentType(org.springframework.http.MediaType.APPLICATION_JSON).content("{}"))
                    .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.status().isOk());
            verify(runtime).callForBrowser(argThat(input -> values[0].equals(input.byUser())), eq(entry), any());
        }
    }
}
