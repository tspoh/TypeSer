package p.root;

import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.mock.web.MockHttpServletRequest;
import tools.jackson.databind.ObjectMapper;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class ControllerSiteApiTests {
    private EntityRootEntryPoint entry() {
        var schema = new EntitySchema(); schema.setId("fixture_c"); schema.setLocalNumber(3);
        var entry = new EntityRootEntryPoint(); entry.setId(5320); entry.setSchema(schema);
        entry.setSiteId((byte)3); entry.setDeleted(false); entry.setRequestMode(Enums.RequestMode.www); return entry;
    }
    private MockHttpServletRequest request(String body) {
        var request = new MockHttpServletRequest("POST","/api/runtime-mcp/open-ai"); request.setLocalPort(5321);
        request.setContent(body.getBytes(java.nio.charset.StandardCharsets.UTF_8)); return request;
    }
    @Test @SuppressWarnings({"unchecked","rawtypes"}) void deliversRawHttpAndUsesRegisteredCurrentSite() throws Exception {
        var runtime = mock(CServicePgSiteApi.class); var entry = entry();
        when(runtime.accepts(entry)).thenReturn(true);
        when(runtime.exchange(eq(entry),eq("mcp"),any())).thenReturn(Map.of("status",401,"headers",Map.of("WWW-Authenticate","Bearer"),"body","PG refusal"));
        var controller = new ControllerSiteApi(runtime,new ObjectMapper()); var request = request("not JSON");
        request.addHeader("Authorization","Bearer opaque_session"); request.addHeader("Cookie","browser=must_not_admit");
        request.addHeader("X-Secret","trusted_ingress_secret"); request.addHeader("X-R1-Origin","https://registered.example.test");
        request.setQueryString("token=1&by_user=other");
        var response = controller.exchange(entry,request,"mcp");
        assertEquals(401,response.getStatusCode().value()); assertEquals("PG refusal",response.getBody());
        var input = ArgumentCaptor.forClass(Map.class); verify(runtime).exchange(eq(entry),eq("mcp"),input.capture());
        assertEquals("not JSON",input.getValue().get("body")); assertEquals("http://localhost:5321",input.getValue().get("origin"));
        assertEquals("token=1&by_user=other",input.getValue().get("query"));
        assertTrue(input.getValue().get("headers").toString().contains("opaque_session"));
        assertFalse(input.getValue().get("headers").toString().contains("cookie"));
        assertFalse(input.getValue().get("headers").toString().contains("trusted_ingress_secret"));
        assertFalse(input.getValue().get("headers").toString().contains("x-r1-origin"));
    }
    @Test void configurationResponseIsNotModifiedByBrowserVersionAdvice() throws Exception {
        var advice = new ConfigurationVersionAdvice(null,null,null);
        var method = new org.springframework.core.MethodParameter(ControllerSiteApi.class.getDeclaredMethod("exchange",EntityRootEntryPoint.class,jakarta.servlet.http.HttpServletRequest.class),-1);
        assertFalse(advice.supports(method,null));
    }
    @Test @SuppressWarnings({"unchecked","rawtypes"}) void tokenRouteDeliversOpaqueFormWithoutJavaOAuthInterpretation() throws Exception {
        var mapping=ControllerSiteApi.class.getDeclaredMethod("exchange",EntityRootEntryPoint.class,jakarta.servlet.http.HttpServletRequest.class)
                .getAnnotation(org.springframework.web.bind.annotation.RequestMapping.class);
        assertTrue(java.util.Arrays.asList(mapping.value()).contains("/api/oauth/{operation}"));
        var runtime=mock(CServicePgSiteApi.class); when(runtime.accepts(any())).thenReturn(true);
        when(runtime.exchange(any(),eq(""),any())).thenReturn(Map.of("status",400,"headers",Map.of("Cache-Control","no-store"),"body","{\"error\":\"invalid_client\"}"));
        var controller=new ControllerSiteApi(runtime,new ObjectMapper()); var request=request("code=synthetic%3Acode&code_verifier=synthetic");
        request.setRequestURI("/api/oauth/token"); request.addHeader("Content-Type","application/x-www-form-urlencoded");
        assertEquals(400,controller.exchange(entry(),request).getStatusCode().value());
        var input=ArgumentCaptor.forClass(Map.class); verify(runtime).exchange(any(),eq(""),input.capture());
        assertEquals("/api/oauth/token",input.getValue().get("path"));
        assertEquals("code=synthetic%3Acode&code_verifier=synthetic",input.getValue().get("body"));
    }
    @Test void boundedTransportRejectsOversizeInvalidUtf8AndDuplicateHeaders() throws Exception {
        var runtime = mock(CServicePgSiteApi.class); when(runtime.accepts(any())).thenReturn(true);
        var controller = new ControllerSiteApi(runtime,new ObjectMapper()); var entry = entry();
        assertEquals(413,controller.exchange(entry,request("x".repeat(32769))).getStatusCode().value());
        var utf8=request(""); utf8.setContent(new byte[]{(byte)0xc3,0x28});
        assertEquals(400,controller.exchange(entry,utf8).getStatusCode().value());
        var duplicate=request(""); duplicate.addHeader("Authorization","one"); duplicate.addHeader("Authorization","two");
        assertEquals(400,controller.exchange(entry,duplicate).getStatusCode().value());
        verify(runtime,never()).exchange(any(),anyString(),any());
    }
    @Test void onlyTypedContinuationFailureGetsFixedInfrastructureResponse() throws Exception {
        var runtime=mock(CServicePgSiteApi.class);var entry=entry();when(runtime.accepts(entry)).thenReturn(true);
        var primary=new IllegalStateException("SQL secret receipt_token transport must stay private");
        var uncertain=new PgHookReceipt.UncertainContinuation(primary);
        when(runtime.exchange(any(),any(),any())).thenThrow(uncertain);
        var response=new ControllerSiteApi(runtime,new ObjectMapper()).exchange(entry,request("opaque"),"mcp");
        assertEquals(409,response.getStatusCode().value());assertEquals("no-store",response.getHeaders().getFirst("Cache-Control"));
        assertEquals("application/json",response.getHeaders().getFirst("Content-Type"));
        assertNull(response.getHeaders().getFirst("Set-Cookie"));assertNull(response.getHeaders().getFirst("X-Configuration-Version"));
        var body=new ObjectMapper().readValue(response.getBody(),Map.class);
        assertEquals(Map.of("code","hook_uncertain","er",uncertain.getMessage()),body);
        assertFalse(response.getBody().contains(primary.getMessage()));assertFalse(body.containsKey("ok"));assertFalse(body.containsKey("msg"));
        assertSame(primary,uncertain.getCause());verify(runtime,times(1)).exchange(any(),any(),any());
        var ordinary=new IllegalStateException("ordinary initial failure");doThrow(ordinary).when(runtime).exchange(any(),any(),any());
        assertSame(ordinary,assertThrows(IllegalStateException.class,()->new ControllerSiteApi(runtime,new ObjectMapper()).exchange(entry,request(""),"mcp")));
    }

    @Test void rejectsHeaderInjectionAndDoesNotDispatchUnavailableEntry() throws Exception {
        var runtime=mock(CServicePgSiteApi.class); var entry=entry(); var controller=new ControllerSiteApi(runtime,new ObjectMapper());
        assertEquals(404,controller.exchange(entry,request("")).getStatusCode().value());
        when(runtime.accepts(entry)).thenReturn(true);
        when(runtime.exchange(any(),any(),any())).thenReturn(Map.of("status",200,"headers",Map.of("X-Test","bad\r\ninjected"),"body",""));
        assertThrows(IllegalStateException.class,()->controller.exchange(entry,request("{}")));
    }
}
