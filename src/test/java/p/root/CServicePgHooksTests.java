package p.root;

import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.ConnectionCallback;
import org.springframework.jdbc.core.JdbcTemplate;
import tools.jackson.databind.ObjectMapper;
import java.sql.CallableStatement;
import java.sql.Connection;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicBoolean;
import static org.mockito.Mockito.*;
import static org.junit.jupiter.api.Assertions.*;

class CServicePgHooksTests {
    @Test @SuppressWarnings({"rawtypes","unchecked"}) void deniedClaimReturnsPgRefusalAfterUnlockWithoutExternalEffect() throws Exception {
        var jdbc = mock(JdbcTemplate.class); var connection = mock(Connection.class);
        var start = mock(CallableStatement.class); var claim = mock(CallableStatement.class);
        when(connection.getAutoCommit()).thenReturn(true);
        when(connection.prepareCall("CALL a_call_runtime(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, false, false, ?::inet)")).thenReturn(start);
        when(connection.prepareCall("CALL a_call_runtime_hook(?,?::smallint,?,?,?,?,?,?,?,?::jsonb,?,?,?::inet)")).thenReturn(claim);
        when(start.getObject(11)).thenReturn(PgHookProtocolTests.request());
        when(claim.getObject(12)).thenReturn("{\"ok\":0,\"claimed\":false,\"code\":\"hook_uncertain\",\"er\":\"No automatic retry is permitted.\"}");
        doAnswer(i->((ConnectionCallback)i.getArgument(0)).doInConnection(connection)).when(jdbc).execute(any(ConnectionCallback.class));
        var http = mock(PgHttpHookExecutor.class); var schema = new EntitySchema(); schema.setId("independent_fixture");
        var entry = new EntityRootEntryPoint(); entry.setSchema(schema); entry.setRequestMode(Enums.RequestMode.dev);
        entry.setSiteId((byte)1); entry.setId(5110);
        var publication = new ConfigurationVersion.State("7","1","7",UUID.randomUUID(),false);
        try (var versions=mockStatic(ConfigurationVersion.class)) {
            versions.when(()->ConfigurationVersion.selectAndLock(connection,schema)).thenReturn(true);
            versions.when(()->ConfigurationVersion.readSelected(connection,5110,false,true)).thenReturn(publication);
            var service = new CServicePgRuntime(jdbc,new ObjectMapper(),mock(BrowserSessionService.class),new BlobImageProcessor(),null,new PgHookRunner(http), org.mockito.Mockito.mock(p.root.EventJournal.class));
            var value = service.call(new PgRequest("custom_trigger",Map.of("trigger_id",1,"value",Map.of("text","fixture"))),entry);
            assertEquals("hook_uncertain",value.get("code")); assertFalse(PgResponse.successful(value));
            assertEquals("No automatic retry is permitted.",value.get("er")); assertTrue(value.containsKey("configuration_version"));
            assertFalse(value.containsKey("receipt_token")); verifyNoInteractions(http);
            verify(jdbc,times(2)).execute(any(ConnectionCallback.class));
            versions.verify(()->ConfigurationVersion.unlock(connection,"independent_fixture"),times(2));
            verify(connection,never()).prepareCall("CALL a_hook_record_receipt(?,?,?::jsonb,?)");
        }
    }
    @Test void httpRunsAfterJdbcAndPublicationUnlockWithFreshClaimAndCompletionPhases() throws Exception {
        exerciseReceiptBoundary(false);
    }
    @Test void dispatchFailureCannotRollbackTheSeparateTransportReceipt() throws Exception {
        exerciseReceiptBoundary(true);
    }
    @Test void uncertainReceiptAndCompletionNeverMakeAnotherAttempt() throws Exception {
        for(var scenario:java.util.List.of("duplicate","missing","null","string","number","malformed-json","receipt-execute","receipt-close",
                "receipt-unlock","callback-exit","complete-execute","complete-drain","complete-close","complete-unlock","fresh-refusal")) {
            exerciseNoReplay(scenario);
        }
    }

    @SuppressWarnings({"rawtypes","unchecked"}) private void exerciseNoReplay(String scenario) throws Exception {
        var jdbc=mock(JdbcTemplate.class);var connection=mock(Connection.class);when(connection.getAutoCommit()).thenReturn(true);
        var start=mock(CallableStatement.class);var claim=mock(CallableStatement.class);var receipt=mock(CallableStatement.class);var complete=mock(CallableStatement.class);
        when(connection.prepareCall("CALL a_call_runtime(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, false, false, ?::inet)")).thenReturn(start);
        when(connection.prepareCall("CALL a_call_runtime_hook(?,?::smallint,?,?,?,?,?,?,?,?::jsonb,?,?,?::inet)")).thenReturn(claim,complete);
        when(connection.prepareCall("CALL a_hook_record_receipt(?,?,?::jsonb,?)")).thenReturn(receipt);
        when(start.getObject(11)).thenReturn(PgHookProtocolTests.request());
        when(claim.getObject(12)).thenReturn("{\"ok\":1,\"claimed\":true,\"receipt_token\":\"bfae4e45-af0d-4e08-8a63-fab4b00823b7\"}");
        String receiptJson=switch(scenario) {
            case "duplicate"->"{\"ok\":1,\"first_receipt\":false}";case "missing"->"{\"ok\":1}";
            case "null"->"{\"ok\":1,\"first_receipt\":null}";case "string"->"{\"ok\":1,\"first_receipt\":\"true\"}";
            case "number"->"{\"ok\":1,\"first_receipt\":1}";case "malformed-json"->"not-json";default->"{\"ok\":1,\"first_receipt\":true}";
        };
        when(receipt.getObject(4)).thenReturn(receiptJson);when(complete.getObject(12)).thenReturn("{\"ok\":1,\"data\":\"complete\"}");
        Exception primary=scenario.equals("complete-drain")?new IllegalStateException("boundary "+scenario):new java.sql.SQLException("boundary "+scenario,"XX901");
        var effects=new java.util.concurrent.atomic.AtomicInteger();
        if(scenario.equals("receipt-execute"))when(receipt.execute()).thenThrow(primary);
        if(scenario.equals("receipt-close"))doThrow(primary).when(receipt).close();
        if(scenario.equals("complete-execute"))when(complete.execute()).thenAnswer(i->{effects.incrementAndGet();throw primary;});
        if(scenario.equals("complete-close"))doThrow(primary).when(complete).close();
        var callbacks=new java.util.concurrent.atomic.AtomicInteger();
        doAnswer(i->{int phase=callbacks.incrementAndGet();Object value=((ConnectionCallback)i.getArgument(0)).doInConnection(connection);
            if(scenario.equals("callback-exit")&&phase==3)throw primary;return value;}).when(jdbc).execute(any(ConnectionCallback.class));
        var http=mock(PgHttpHookExecutor.class);when(http.execute(any(),any())).thenReturn(PgHookProtocol.HttpResult.failed(PgHookProtocol.Outcome.UNKNOWN,1));
        var schema=new EntitySchema();schema.setId("independent_fixture");var entry=new EntityRootEntryPoint();entry.setSchema(schema);
        entry.setId(5110);entry.setSiteId((byte)1);entry.setRequestMode(Enums.RequestMode.dev);
        var journal=mock(EventJournal.class);if(scenario.equals("complete-drain"))doThrow(primary).when(journal).drain(isNull(),same(complete),isNull());
        try(var versions=mockStatic(ConfigurationVersion.class)) {
            versions.when(()->ConfigurationVersion.selectAndLock(connection,schema)).thenReturn(true);
            var publication=new ConfigurationVersion.State("7","1","7",UUID.randomUUID(),false);
            versions.when(()->ConfigurationVersion.readSelected(connection,5110,false,true)).thenReturn(publication,publication,
                    scenario.equals("fresh-refusal")?new ConfigurationVersion.State("8","2","8",UUID.randomUUID(),true):publication);
            var unlocks=new java.util.concurrent.atomic.AtomicInteger();
            versions.when(()->ConfigurationVersion.unlock(connection,"independent_fixture")).thenAnswer(i->{int phase=unlocks.incrementAndGet();
                if(scenario.equals("receipt-unlock")&&phase==3||scenario.equals("complete-unlock")&&phase==4)throw primary;return null;});
            var service=new CServicePgRuntime(jdbc,new ObjectMapper(),mock(BrowserSessionService.class),new BlobImageProcessor(),null,new PgHookRunner(http),journal);
            var request=new PgRequest("custom_trigger",Map.of("trigger_id",1,"value",Map.of()));
            boolean completes=scenario.startsWith("complete-")||scenario.equals("fresh-refusal");
            if(scenario.equals("fresh-refusal")) {
                var output=service.call(request,entry);assertEquals("configuration_changed",output.get("code"));assertFalse(PgResponse.successful(output));
                assertTrue(output.containsKey("configuration_version"));verify(complete,never()).execute();
            } else {
                var error=assertThrows(PgHookReceipt.UncertainContinuation.class,()->service.call(request,entry),scenario);
                if(scenario.equals("duplicate"))assertNull(error.getCause());else assertNotNull(error.getCause());
                if(scenario.equals("malformed-json"))assertTrue(error.getCause().getClass().getPackageName().startsWith("tools.jackson."));
                else if(scenario.contains("-")&&!scenario.equals("fresh-refusal"))assertSame(primary,error.getCause(),scenario);
            }
            verify(http,times(1)).execute(any(),any());verify(receipt,times(1)).execute();verify(receipt,times(1)).close();
            verify(jdbc,times(completes?4:3)).execute(any(ConnectionCallback.class));
            if(!completes)verify(complete,never()).execute();else if(!scenario.equals("fresh-refusal"))verify(complete,times(1)).execute();
            verify(connection,never()).commit();verify(connection,never()).rollback();
            if(scenario.equals("complete-execute"))assertEquals(1,effects.get());
            if(scenario.startsWith("complete-"))verify(journal).callFailed(isNull(),eq("dev"),eq("custom_trigger"),eq("hook"),same(primary));
        }
    }

    @SuppressWarnings({"rawtypes","unchecked"}) private void exerciseReceiptBoundary(boolean refuseDispatch) throws Exception {
        var jdbc = mock(JdbcTemplate.class); var connection = mock(Connection.class);
        var start = mock(CallableStatement.class); var claim = mock(CallableStatement.class); var complete = mock(CallableStatement.class);
        var receipt = mock(CallableStatement.class);
        var inDatabase = new AtomicBoolean(); var locked = new AtomicBoolean();
        when(connection.getAutoCommit()).thenReturn(true);
        when(connection.prepareCall("CALL a_call_runtime(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, false, false, ?::inet)")).thenReturn(start);
        when(connection.prepareCall("CALL a_call_runtime_hook(?,?::smallint,?,?,?,?,?,?,?,?::jsonb,?,?,?::inet)")).thenReturn(claim,complete);
        when(connection.prepareCall("CALL a_hook_record_receipt(?,?,?::jsonb,?)")).thenReturn(receipt);
        when(receipt.getObject(4)).thenReturn("{\"ok\":1,\"first_receipt\":true}");
        when(start.getObject(11)).thenReturn(PgHookProtocolTests.request());
        when(claim.getObject(12)).thenReturn("{\"ok\":1,\"claimed\":true,\"receipt_token\":\"bfae4e45-af0d-4e08-8a63-fab4b00823b7\"}");
        when(complete.getObject(12)).thenReturn("{\"ok\":1,\"data\":{\"raw_received\":true},\"future\":[null,true]}");
        doAnswer(invocation -> {
            assertFalse(inDatabase.getAndSet(true));
            try { return ((ConnectionCallback)invocation.getArgument(0)).doInConnection(connection); }
            finally { inDatabase.set(false); }
        }).when(jdbc).execute(any(ConnectionCallback.class));
        var http = mock(PgHttpHookExecutor.class); var raw = new PgHookProtocol.HttpResult("response",503,java.util.List.of(),"AP8=",50);
        when(http.execute(any(),any())).thenAnswer(invocation -> {
            assertFalse(inDatabase.get(),"HTTP must not hold a JDBC callback/connection"); assertFalse(locked.get(),"HTTP must release publication lock");
            return raw;
        });
        var schema = new EntitySchema(); schema.setId("independent_fixture"); var entry = new EntityRootEntryPoint();
        entry.setSchema(schema); entry.setRequestMode(Enums.RequestMode.dev); entry.setSiteId((byte)1); entry.setId(5110);
        var publication = new ConfigurationVersion.State("7","1","7",UUID.randomUUID(),false);
        try (var versions=mockStatic(ConfigurationVersion.class)) {
            versions.when(()->ConfigurationVersion.selectAndLock(connection,schema)).thenAnswer(i->{ assertFalse(locked.getAndSet(true)); return true; });
            versions.when(()->ConfigurationVersion.readSelected(connection,5110,false,true)).thenReturn(publication);
            versions.when(()->ConfigurationVersion.unlock(connection,"independent_fixture")).thenAnswer(i->{ assertTrue(locked.getAndSet(false)); return null; });
            var service = new CServicePgRuntime(jdbc,new ObjectMapper(),mock(BrowserSessionService.class),new BlobImageProcessor(),null,new PgHookRunner(http), org.mockito.Mockito.mock(p.root.EventJournal.class));
            var request = new PgRequest("custom_trigger",Map.of("trigger_id",1,"value",Map.of("text","fixture")));
            if (refuseDispatch) {
                when(complete.execute()).thenThrow(new java.sql.SQLException("Publication changed"));
                assertThrows(Exception.class, () -> service.call(request,entry));
            } else {
                var result = service.call(request,entry);
                assertTrue(PgResponse.successful(result)); assertTrue(result.containsKey("future")); assertTrue(result.containsKey("configuration_version"));
            }
            verify(http,times(1)).execute(any(),any()); verify(jdbc,times(4)).execute(any(ConnectionCallback.class));
            versions.verify(()->ConfigurationVersion.unlock(connection,"independent_fixture"),times(4));
            verify(claim).setBoolean(11,true); verify(complete).setBoolean(11,false);
            var phases = inOrder(claim,http,receipt,complete);
            phases.verify(claim).execute(); phases.verify(http).execute(any(),any());
            phases.verify(receipt).execute(); phases.verify(complete).execute();
            verify(receipt).setObject(2, UUID.fromString("bfae4e45-af0d-4e08-8a63-fab4b00823b7"));
            var journal=(EventJournal)org.springframework.test.util.ReflectionTestUtils.getField(service,"journal");
            verify(journal).drain(null,start,null);
            verify(journal).drain(null,claim,null);
            verify(journal).drain(isNull(),same(complete),refuseDispatch?isA(java.sql.SQLException.class):isNull());
            var journalOrder=inOrder(receipt,complete,journal);journalOrder.verify(receipt).execute();journalOrder.verify(complete).execute();
            journalOrder.verify(journal).drain(isNull(),same(complete),any());
            journalOrder.verify(complete).close();verify(connection,never()).rollback();
            if(refuseDispatch) verify(journal,times(1)).callFailed(isNull(),eq("dev"),eq("custom_trigger"),eq("hook"),isA(java.sql.SQLException.class));
            else verify(journal,never()).callFailed(any(),anyString(),anyString(),anyString(),any());
            assertFalse(inDatabase.get()); assertFalse(locked.get());
        }
    }
}
