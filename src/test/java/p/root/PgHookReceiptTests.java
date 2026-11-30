package p.root;

import org.junit.jupiter.api.Test;
import java.util.Map;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import org.springframework.jdbc.core.ConnectionCallback;
import org.springframework.jdbc.core.JdbcTemplate;
import tools.jackson.databind.ObjectMapper;

class PgHookReceiptTests {
    @Test void deniedClaimHasNoReceiptCapability() {
        assertNull(PgHookReceipt.claimToken(Map.of("ok",0,"claimed",false)));
    }
    @Test void successfulClaimRequiresCapabilityBeforeHttp() {
        for (var token : java.util.List.of("", "bad", "00000000-0000-0000-0000-000000000000", 123)) {
            assertThrows(IllegalArgumentException.class, () -> PgHookReceipt.claimToken(Map.of("ok",1,"claimed",true,"receipt_token",token)));
        }
        assertThrows(IllegalArgumentException.class, () -> PgHookReceipt.claimToken(Map.of("ok",1,"claimed",true)));
    }

    @Test void strictFirstReceiptReturnsOnlyAfterCompleteJdbcLifecycle() throws Exception {
        for (boolean first : new boolean[]{true,false}) {
            var events = new java.util.ArrayList<String>();
            assertEquals(first, record("{\"ok\":1,\"first_receipt\":"+first+"}","",events));
            assertEquals(java.util.List.of("execute","close","unlock","callback-exit","return"),events);
        }
    }

    @Test void missingAndNonBooleanFirstReceiptCannotBecomePermission() {
        for (var value : java.util.List.of("missing","null","\"true\"","\"false\"","0","1","[]","{}")) {
            var json = value.equals("missing") ? "{\"ok\":1}" : "{\"ok\":1,\"first_receipt\":"+value+"}";
            var events = new java.util.ArrayList<String>();
            assertThrows(IllegalStateException.class,()->record(json,"",events),value);
            assertTrue(events.contains("close"));assertTrue(events.contains("unlock"));assertFalse(events.contains("return"));
        }
        assertThrows(IllegalStateException.class,()->record("{\"ok\":0,\"first_receipt\":true}","",new java.util.ArrayList<>()));
    }

    @Test void callbackCloseAndUnlockFailuresCannotReturnTrue() {
        for (var fault : java.util.List.of("execute","read","malformed-json","close","unlock","callback-exit")) {
            var events = new java.util.ArrayList<String>();
            var error = assertThrows(Exception.class,()->record("{\"ok\":1,\"first_receipt\":true}",fault,events),fault);
            if(fault.equals("malformed-json"))assertTrue(error.getClass().getPackageName().startsWith("tools.jackson."),error.toString());
            else assertTrue(error.getMessage().contains(fault),error.toString());
            assertTrue(events.contains("close"));assertTrue(events.contains("unlock"));assertFalse(events.contains("return"));
        }
    }

    @Test @SuppressWarnings({"unchecked","rawtypes"}) void nullJdbcCallbackResultIsAnError() {
        var hook=(PgHookProtocol.HttpHook)PgHookProtocol.decode(new ObjectMapper(),PgHookProtocolTests.request());
        assertThrows(IllegalStateException.class,()->PgHookReceipt.record(mock(JdbcTemplate.class),new ObjectMapper(),mock(EntitySchema.class),
                hook,java.util.UUID.randomUUID(),PgHookProtocol.HttpResult.failed(PgHookProtocol.Outcome.UNKNOWN,1)));
    }

    @SuppressWarnings({"unchecked","rawtypes"})
    private boolean record(String json,String fault,java.util.List<String> events) throws Exception {
        var jdbc=mock(JdbcTemplate.class);var connection=mock(java.sql.Connection.class);var statement=mock(java.sql.CallableStatement.class);
        when(connection.getAutoCommit()).thenReturn(true);when(connection.prepareCall(anyString())).thenReturn(statement);
        when(statement.getObject(4)).thenAnswer(i->{if(fault.equals("read"))throw new IllegalStateException("read");return fault.equals("malformed-json")?"not-json":json;});
        when(statement.execute()).thenAnswer(i->{events.add("execute");if(fault.equals("execute"))throw new java.sql.SQLException("execute");return false;});
        doAnswer(i->{events.add("close");if(fault.equals("close"))throw new java.sql.SQLException("close");return null;}).when(statement).close();
        doAnswer(i->{Object result;try {result=((ConnectionCallback)i.getArgument(0)).doInConnection(connection);}finally {events.add("callback-exit");}
            if(fault.equals("callback-exit"))throw new IllegalStateException("callback-exit");return result;}).when(jdbc).execute(any(ConnectionCallback.class));
        var schema=new EntitySchema();schema.setId("independent_fixture");
        var hook=(PgHookProtocol.HttpHook)PgHookProtocol.decode(new ObjectMapper(),PgHookProtocolTests.request());
        try(var versions=mockStatic(ConfigurationVersion.class)) {
            versions.when(()->ConfigurationVersion.selectAndLock(connection,schema)).thenReturn(true);
            versions.when(()->ConfigurationVersion.unlock(connection,"independent_fixture")).thenAnswer(i->{events.add("unlock");if(fault.equals("unlock"))throw new java.sql.SQLException("unlock");return null;});
            boolean first=PgHookReceipt.record(jdbc,new ObjectMapper(),schema,hook,java.util.UUID.randomUUID(),PgHookProtocol.HttpResult.failed(PgHookProtocol.Outcome.UNKNOWN,1));
            events.add("return");return first;
        }
    }

    @Test void noReplaySqlSourceContractsDoNotClaimDatabaseExecution() throws Exception {
        var sql=java.nio.file.Files.readString(java.nio.file.Path.of("src/sql/runtime/1400-runtime-hooks.sql"));
        var receipt=routine(sql,"CREATE OR REPLACE PROCEDURE a_hook_record_receipt(");
        ordered(receipt,"FOR UPDATE","first_receipt := saved.status = 'claimed'");
        ordered(receipt,"a_hook_validate_transport","first_receipt :=");
        assertTrue(receipt.contains("IF first_receipt THEN"));assertTrue(receipt.contains("'first_receipt',first_receipt"));
        var replay=routine(sql,"CREATE FUNCTION a_hook_replay(");
        ordered(replay,"h.consumed_output IS NULL","IF hook.status = 'pending'");
        ordered(replay,"Operation authority or payload changed","h.consumed_output IS NULL");
        var transition=routine(sql,"CREATE PROCEDURE a_hook_transition(");
        ordered(transition,"IF claim_only THEN","IF saved.status <> 'consumed'");
        var claim=transition.substring(transition.indexOf("IF claim_only THEN"),transition.indexOf("IF saved.status <> 'consumed'"));
        ordered(claim,"h.consumed_output IS NULL","status = 'claimed'");
        assertFalse(claim.contains("h.hook_id <> saved.hook_id"));
        var complete=transition.substring(transition.indexOf("IF saved.status <> 'consumed'"));
        assertTrue(complete.contains("saved.response IS DISTINCT FROM transport"));
        ordered(complete,"h.hook_id <> saved.hook_id","replay := saved.consumed_output");
        assertFalse(complete.contains("UPDATE a_hook SET status = 'consumed'"));
        var recover=routine(sql,"CREATE PROCEDURE a_hook_recover(");
        assertTrue(recover.contains("replay := a_hook_replay(ctx)"));assertFalse(recover.contains("CALL "));assertFalse(recover.contains("saved.response"));
        assertFalse(routine(sql,"CREATE PROCEDURE a_hook_finish(").contains("UPDATE a_hook SET"));
        assertFalse(routine(sql,"CREATE FUNCTION a_hook_pending(").contains("consumed_output"));
        var browser=routine(sql,"CREATE PROCEDURE a_call_runtime_hook(");
        assertTrue(browser.contains("CASE WHEN result.failed THEN NULL ELSE a_hook_pending(ctx) END"));
        assertTrue(browser.contains("EXCEPTION WHEN others"));assertTrue(browser.contains("WHERE a_hook.hook_id = a_call_runtime_hook.hook_id"));
        var site=routine(java.nio.file.Files.readString(java.nio.file.Path.of("src/sql/runtime/3000-mode-site-api.sql")),"CREATE OR REPLACE PROCEDURE a_call_site_api(");
        int dispatch=site.indexOf("CALL a_site_api_dispatch(ctx,result,policy.target,clean_request,data)");
        assertTrue(dispatch>=0);ordered(site.substring(dispatch),"IF result.failed THEN RAISE EXCEPTION","output := a_hook_pending");
        assertTrue(site.contains("IF hook_id IS NOT NULL AND NOT claim_only THEN"));
        ordered(site,"WHERE a_hook.hook_id = a_call_site_api.hook_id","CALL a_hook_finish(ctx,output)");
    }

    private void ordered(String source,String first,String second) {
        int before=source.indexOf(first),after=source.indexOf(second);
        assertTrue(before>=0,"Missing source marker: "+first);assertTrue(after>=0,"Missing source marker: "+second);
        assertTrue(before<after,first+" must precede "+second);
    }

    private String routine(String source,String declaration) {
        int start=source.indexOf(declaration);assertTrue(start>=0,declaration);
        int end=source.indexOf("$$;",start);assertTrue(end>start,declaration);return source.substring(start,end);
    }
}
