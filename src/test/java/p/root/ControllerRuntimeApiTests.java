package p.root;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import tools.jackson.databind.ObjectMapper;
import java.util.Map;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class ControllerRuntimeApiTests {
    private EntityRootEntryPoint entry(Enums.RequestMode mode) {
        var schema = new EntitySchema(); schema.setId("fixture_a"); schema.setLocalNumber(4);
        var entry = new EntityRootEntryPoint(); entry.setSchema(schema); entry.setId(4430);
        entry.setSiteId((byte) 2); entry.setRequestMode(mode); entry.setDeleted(false);
        return entry;
    }

    @Test void mcpUsesItsOwnNamespaceWithArbitraryConfigurationProcedureAndRawResponse() throws Exception {
        var runtime = mock(CServicePgRuntime.class); var http = mock(CServicePgSiteApi.class);
        var mapper = tools.jackson.databind.json.JsonMapper.builder().build(); var entry = entry(Enums.RequestMode.www);
        when(http.accepts(entry)).thenReturn(true);
        when(http.exchange(eq(entry), anyString(), any())).thenReturn(Map.of("status", 202, "headers", Map.of("X-From-Pg", "yes"), "body", "plain response"));
        var mvc = MockMvcBuilders.standaloneSetup(new ControllerRuntimeApi(runtime,mapper), new ControllerSiteApi(http,mapper)).build();
        for (var procedure : new String[]{"open-ai", "another_configuration_trigger", "view"}) {
            mvc.perform(post("/api/runtime-mcp/" + procedure).requestAttr("entryPoint", entry).requestAttr("productionRuntime", true)
                    .with(request -> { request.setLocalPort(4431); return request; })
                    .header("Authorization", "Bearer opaque-test-session").contentType("text/plain").content("raw request"))
                    .andExpect(status().isAccepted()).andExpect(header().string("X-From-Pg","yes"))
                    .andExpect(content().string("plain response"));
            verify(http).exchange(eq(entry),eq(procedure),argThat(input -> input.get("path").equals("/api/runtime-mcp/"+procedure)
                    && input.get("body").equals("raw request")));
        }
        verifyNoInteractions(runtime);
    }

    @ParameterizedTest @ValueSource(strings = {"custom_trigger", "view", "save_obj"})
    void browserKeepsEnvelopeAndJsonValidationForEveryProcedure(String procedure) throws Exception {
        var runtime = mock(CServicePgRuntime.class); var http = mock(CServicePgSiteApi.class); var mapper = tools.jackson.databind.json.JsonMapper.builder().build();
        var entry = entry(Enums.RequestMode.www);
        when(runtime.callForBrowser(any(),eq(entry),any())).thenReturn(Map.of("ok",1,"value","browser response"));
        var mvc = MockMvcBuilders.standaloneSetup(new ControllerRuntimeApi(runtime,mapper),new ControllerSiteApi(http,mapper))
                .defaultRequest(post("/").requestAttr("browserCookieHash","hash").requestAttr("browserOrigin","https://qa-www.fixture.example.test")).build();
        mvc.perform(post("/api/runtime/" + procedure).requestAttr("entryPoint",entry).requestAttr("productionRuntime",false)
                .requestAttr("browserCookieHash","hash").requestAttr("browserOrigin","https://qa-www.fixture.example.test")
                .contentType("application/json").content("{\"trigger_id\":123,\"value\":{}}"))
                .andExpect(status().isOk()).andExpect(content().json("{\"ok\":1,\"value\":\"browser response\"}"));
        for (var body : new String[]{"not JSON", "null", "[]"}) {
            mvc.perform(post("/api/runtime/" + procedure).requestAttr("entryPoint",entry).requestAttr("productionRuntime",false)
                    .contentType("application/json").content(body)).andExpect(status().isBadRequest());
        }
        mvc.perform(get("/api/runtime/view").requestAttr("entryPoint",entry).requestAttr("productionRuntime",false))
                .andExpect(status().isMethodNotAllowed());
        mvc.perform(post("/api/runtime/view").requestAttr("entryPoint",entry).requestAttr("productionRuntime",false)
                .contentType("text/plain").content("{}")).andExpect(status().isUnsupportedMediaType());
        verify(runtime,times(1)).callForBrowser(any(),eq(entry),any()); verifyNoInteractions(http);
        verify(runtime,never()).call(any(),eq(entry),any());
    }

    @ParameterizedTest @ValueSource(strings = {"custom_trigger", "view", "save_obj"})
    void browserIpComesFromServerTransportNotBodyOrForwardedHeader(String procedure) throws Exception {
        var runtime = mock(CServicePgRuntime.class); var mapper = tools.jackson.databind.json.JsonMapper.builder().build();
        var point = entry(Enums.RequestMode.www);
        when(runtime.callForBrowser(any(), eq(point), any())).thenReturn(Map.of("ok", 1));
        var mvc = MockMvcBuilders.standaloneSetup(new ControllerRuntimeApi(runtime, mapper)).build();
        mvc.perform(post("/api/runtime/" + procedure).requestAttr("entryPoint", point).requestAttr("productionRuntime", false)
                .requestAttr("browserCookieHash", "hash").requestAttr("browserOrigin", "https://fixture.example.test")
                .with(request -> {request.setRemoteAddr("192.0.2.10"); return request;})
                .header("X-Forwarded-For", "203.0.113.99").contentType("application/json")
                .content("{\"trigger_id\":123,\"value\":{},\"client_ip\":\"203.0.113.99\"}"))
                .andExpect(status().isOk());
        verify(runtime).callForBrowser(argThat(request -> "192.0.2.10".equals(request.clientIp())), eq(point), any());
    }

    @Test void allOrdinaryProceduresKeepTheBrowserTransportEvenWhenTheirNameMatchesMcp() throws Exception {
        var runtime=mock(CServicePgRuntime.class); var http=mock(CServicePgSiteApi.class);
        var mapper=tools.jackson.databind.json.JsonMapper.builder().build(); var entry=entry(Enums.RequestMode.www);
        when(runtime.callForBrowser(any(),eq(entry),any())).thenReturn(Map.of("ok",0,"msg",java.util.List.of("Unknown procedure")));
        var mvc=MockMvcBuilders.standaloneSetup(new ControllerRuntimeApi(runtime,mapper),new ControllerSiteApi(http,mapper)).build();
        for (var procedure : new String[]{"open-ai", "mcp", "future_procedure"}) {
            mvc.perform(post("/api/runtime/"+procedure).requestAttr("entryPoint",entry).requestAttr("productionRuntime",true)
                    .requestAttr("browserCookieHash","hash").requestAttr("browserOrigin","https://qa-open-ai.fixture.example.test")
                    .header("Authorization","Bearer must-not-select-mcp").contentType("application/json").content("{}"))
                    .andExpect(status().isOk()).andExpect(content().json("{\"ok\":0,\"msg\":[\"Unknown procedure\"]}"));
            verify(runtime).callForBrowser(argThat(request -> procedure.equals(request.proc()) && "hash".equals(request.browserCookieHash())),eq(entry),any());
        }
        verifyNoInteractions(http);
    }

    @Test void mcpResponseGetsNoBrowserVersionEnvelopeOnAnOrdinarySite() throws Exception {
        var advice = new ConfigurationVersionAdvice(null,null,new ObjectMapper());
        var method = new org.springframework.core.MethodParameter(ControllerSiteApi.class.getDeclaredMethod(
                "configurationRequest",EntityRootEntryPoint.class,String.class,jakarta.servlet.http.HttpServletRequest.class),-1);
        org.junit.jupiter.api.Assertions.assertFalse(advice.supports(method,null));
    }
}
