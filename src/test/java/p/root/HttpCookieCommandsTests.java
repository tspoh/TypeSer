package p.root;

import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import java.util.List;
import java.util.Map;
import static org.junit.jupiter.api.Assertions.*;

class HttpCookieCommandsTests {
    private EntityRootEntryPoint auth() {
        var entry=new EntityRootEntryPoint(); entry.setRequestMode(Enums.RequestMode.auth); return entry;
    }
    private Map<String,Object> command(String action,String value,int age) {
        return Map.of("purpose","auth_intent","action",action,"binding","0199cccc-0000-7000-8000-000000000001","value",value,"max_age",age);
    }
    @Test void fixedHostCookieIsHttpOnlyAndHashUsesOnlyItsOwnBinding() {
        var secret="a".repeat(64); var entry=auth();
        var rendered=HttpCookieCommands.render(List.of(command("set",secret,600)),entry,true).getFirst();
        assertTrue(rendered.startsWith("__Host-R1_AUTH_0199cccc000070008000000000000001="));
        assertTrue(rendered.contains("HttpOnly") && rendered.contains("Secure") && rendered.contains("SameSite=Lax")
                && rendered.contains("Path=/") && rendered.contains("Max-Age=600"));
        assertFalse(rendered.contains("Domain="));
        var request=new MockHttpServletRequest();
        request.setCookies(new Cookie("__Host-R1_AUTH_0199cccc000070008000000000000001",secret),new Cookie("unrelated","opaque"));
        assertEquals(64,HttpCookieCommands.intentHash(request,"0199cccc-0000-7000-8000-000000000001",true).length());
        assertEquals("",HttpCookieCommands.intentHash(request,"0199cccc-0000-7000-8000-000000000002",true));
        request.setCookies(new Cookie("__Host-R1_AUTH_0199cccc000070008000000000000001",secret),
                new Cookie("__Host-R1_AUTH_0199cccc000070008000000000000001",secret));
        assertThrows(Errors.ErrorCritical.class,()->HttpCookieCommands.intentHash(request,"0199cccc-0000-7000-8000-000000000001",true));
    }
    @Test void rejectsOtherPurposeInvalidValuesLifetimesAndDuplicateCommands() {
        var entry=auth();
        for(var invalid:List.of(command("set","bad",600),command("set","a".repeat(64),601),command("clear","secret",0),command("clear","",1)))
            assertThrows(IllegalStateException.class,()->HttpCookieCommands.render(List.of(invalid),entry,true));
        var wrongPurpose=new java.util.HashMap<>(command("clear","",0)); wrongPurpose.put("purpose","browser_session");
        assertThrows(IllegalStateException.class,()->HttpCookieCommands.render(List.of(wrongPurpose),entry,true));
        var injected=new java.util.HashMap<>(command("clear","",0)); injected.put("domain","thirdparty.example");
        assertThrows(IllegalStateException.class,()->HttpCookieCommands.render(List.of(injected),entry,true));
        assertThrows(IllegalStateException.class,()->HttpCookieCommands.render(List.of(command("clear","",0),command("clear","",0)),entry,true));
        entry.setRequestMode(Enums.RequestMode.www);
        assertThrows(IllegalStateException.class,()->HttpCookieCommands.render(List.of(command("set","a".repeat(64),600)),entry,true));
    }
}
