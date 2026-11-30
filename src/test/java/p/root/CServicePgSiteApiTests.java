package p.root;

import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.ConnectionCallback;
import org.springframework.jdbc.core.JdbcTemplate;
import tools.jackson.databind.ObjectMapper;
import java.sql.*;
import java.util.Map;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class CServicePgSiteApiTests {
    private record Fixture(CServicePgSiteApi service, EntityRootEntryPoint entry, Connection connection,
                           CallableStatement call, ResultSet publication, PreparedStatement unlock) {}
    @SuppressWarnings({"unchecked","rawtypes"}) private Fixture fixture() throws Exception {
        var jdbc=mock(JdbcTemplate.class); var connection=mock(Connection.class); when(connection.getAutoCommit()).thenReturn(true);
        var selected=mock(ResultSet.class); var selection=mock(PreparedStatement.class);
        when(selected.next()).thenReturn(true); when(selected.getBoolean(1)).thenReturn(true); when(selection.executeQuery()).thenReturn(selected);
        var publication=mock(ResultSet.class); var version=mock(PreparedStatement.class);
        when(publication.next()).thenReturn(true); when(publication.getString(1)).thenReturn("32");
        when(publication.getString(2)).thenReturn("0"); when(publication.getString(3)).thenReturn("0"); when(version.executeQuery()).thenReturn(publication);
        var unlock=mock(PreparedStatement.class);
        when(connection.prepareStatement(anyString())).thenAnswer(invocation->{String sql=invocation.getArgument(0);
            if(sql.startsWith("WITH selected AS MATERIALIZED"))return selection;
            if(sql.startsWith("SELECT p.pg_version"))return version;
            if(sql.startsWith("SELECT pg_advisory_unlock_shared"))return unlock;
            throw new AssertionError("Unexpected site API SQL");});
        var call=mock(CallableStatement.class); when(connection.prepareCall(anyString())).thenReturn(call);
        when(call.getObject(8)).thenReturn("{\"status\":200,\"headers\":{},\"body\":\"PG response\"}");
        doAnswer(invocation->((ConnectionCallback)invocation.getArgument(0)).doInConnection(connection)).when(jdbc).execute(any(ConnectionCallback.class));
        var schema=new EntitySchema(); schema.setId("fixture_c"); schema.setLocalNumber(3);
        var entry=new EntityRootEntryPoint(); entry.setId(5320); entry.setSiteId((byte)3); entry.setDeleted(false);
        entry.setSchema(schema); entry.setRequestMode(Enums.RequestMode.www);
        var mapper=new ObjectMapper(); var hooks=new PgHookRunner(mock(PgHttpHookExecutor.class));
        return new Fixture(new CServicePgSiteApi(jdbc,mapper,hooks, org.mockito.Mockito.mock(p.root.EventJournal.class)),entry,connection,call,publication,unlock);
    }
    @Test void publishedApiNeedsNoBundleAndIdentityIsResolvedInPg() throws Exception {
        var f=fixture(); var result=f.service.exchange(f.entry,"mcp",Map.of("body","raw"));
        assertEquals("PG response",result.get("body"));
        verify(f.call).setByte(1,(byte)3); verify(f.call).setString(2,"www"); verify(f.call).setString(3,"mcp");
        verify(f.connection).prepareCall("CALL a_call_site_api(?::smallint,?, ?, ?::jsonb, ?, ?::jsonb, ?, ?)");
        verify(f.unlock).execute();
        var journal=(EventJournal)org.springframework.test.util.ReflectionTestUtils.getField(f.service,"journal");
        var order=inOrder(journal,f.call);order.verify(journal).prepare(f.connection,"fixture_c");order.verify(f.call).execute();
        order.verify(journal).drain(null,f.call,null);order.verify(f.call).close();
    }
    @Test void unpublishedConfigurationCannotDispatchAndFailureUnlocks() throws Exception {
        var f=fixture(); when(f.publication.getString(1)).thenReturn("0");
        assertEquals(503,f.service.exchange(f.entry,"mcp",Map.of()).get("status"));
        verify(f.connection,never()).prepareCall(anyString()); verify(f.unlock).execute();
        var broken=fixture(); when(broken.call.execute()).thenThrow(new SQLException("test failure"));
        assertThrows(Exception.class,()->broken.service.exchange(broken.entry,"mcp",Map.of())); verify(broken.unlock).execute();
        var journal=(EventJournal)org.springframework.test.util.ReflectionTestUtils.getField(broken.service,"journal");
        verify(journal).drain(isNull(),same(broken.call),isA(SQLException.class));
        verify(journal).callFailed(isNull(),eq("www"),eq("mcp"),eq("site-api"),isA(SQLException.class));
        verify(broken.call,times(1)).execute();verify(broken.connection,never()).rollback();
    }
    @Test void receiptAndCompletionFailuresCannotRetryTheSiteBusinessCall() throws Exception {
        for(var scenario:java.util.List.of("duplicate","missing","null","string","number","malformed-json","receipt-execute","receipt-close",
                "receipt-unlock","callback-exit","complete-execute","complete-drain","complete-close","complete-unlock","fresh-refusal")) {
            exerciseNoReplay(scenario);
        }
    }

    @SuppressWarnings({"unchecked","rawtypes"}) private void exerciseNoReplay(String scenario) throws Exception {
        var jdbc=mock(JdbcTemplate.class);var connection=mock(Connection.class);when(connection.getAutoCommit()).thenReturn(true);
        var start=mock(CallableStatement.class);var claim=mock(CallableStatement.class);var receipt=mock(CallableStatement.class);var complete=mock(CallableStatement.class);
        when(connection.prepareCall("CALL a_call_site_api(?::smallint,?, ?, ?::jsonb, ?, ?::jsonb, ?, ?)")).thenReturn(start,claim,complete);
        when(connection.prepareCall("CALL a_hook_record_receipt(?,?,?::jsonb,?)")).thenReturn(receipt);
        when(start.getObject(8)).thenReturn(PgHookProtocolTests.request());
        when(claim.getObject(8)).thenReturn("{\"ok\":1,\"claimed\":true,\"receipt_token\":\"bfae4e45-af0d-4e08-8a63-fab4b00823b7\"}");
        String receiptJson=switch(scenario) {
            case "duplicate"->"{\"ok\":1,\"first_receipt\":false}";case "missing"->"{\"ok\":1}";
            case "null"->"{\"ok\":1,\"first_receipt\":null}";case "string"->"{\"ok\":1,\"first_receipt\":\"true\"}";
            case "number"->"{\"ok\":1,\"first_receipt\":1}";case "malformed-json"->"not-json";default->"{\"ok\":1,\"first_receipt\":true}";
        };
        when(receipt.getObject(4)).thenReturn(receiptJson);when(complete.getObject(8)).thenReturn("{\"status\":200,\"headers\":{},\"body\":\"done\"}");
        Exception primary=scenario.equals("complete-drain")?new IllegalStateException("site boundary "+scenario):new SQLException("site boundary "+scenario,"XX902");
        var effects=new java.util.concurrent.atomic.AtomicInteger();
        if(scenario.equals("receipt-execute"))when(receipt.execute()).thenThrow(primary);
        if(scenario.equals("receipt-close"))doThrow(primary).when(receipt).close();
        if(scenario.equals("complete-execute"))when(complete.execute()).thenAnswer(i->{effects.incrementAndGet();throw primary;});
        if(scenario.equals("complete-close"))doThrow(primary).when(complete).close();
        var callbacks=new java.util.concurrent.atomic.AtomicInteger();
        doAnswer(i->{int phase=callbacks.incrementAndGet();Object value=((ConnectionCallback)i.getArgument(0)).doInConnection(connection);
            if(scenario.equals("callback-exit")&&phase==3)throw primary;return value;}).when(jdbc).execute(any(ConnectionCallback.class));
        var http=mock(PgHttpHookExecutor.class);when(http.execute(any(),any())).thenReturn(PgHookProtocol.HttpResult.failed(PgHookProtocol.Outcome.UNKNOWN,1));
        var schema=new EntitySchema();schema.setId("fixture_c");schema.setLocalNumber(3);
        var entry=new EntityRootEntryPoint();entry.setSchema(schema);entry.setId(5320);entry.setSiteId((byte)3);entry.setRequestMode(Enums.RequestMode.www);entry.setDeleted(false);
        var journal=mock(EventJournal.class);if(scenario.equals("complete-drain"))doThrow(primary).when(journal).drain(isNull(),same(complete),isNull());
        try(var versions=mockStatic(ConfigurationVersion.class)) {
            versions.when(()->ConfigurationVersion.selectAndLock(connection,schema)).thenReturn(true);
            var publication=new ConfigurationVersion.State("7","0","0",null,false);
            versions.when(()->ConfigurationVersion.readSelected(connection,5320,false,true)).thenReturn(publication,publication,
                    scenario.equals("fresh-refusal")?new ConfigurationVersion.State("0","0","0",null,false):publication);
            var unlocks=new java.util.concurrent.atomic.AtomicInteger();
            versions.when(()->ConfigurationVersion.unlock(connection,"fixture_c")).thenAnswer(i->{int phase=unlocks.incrementAndGet();
                if(scenario.equals("receipt-unlock")&&phase==3||scenario.equals("complete-unlock")&&phase==4)throw primary;return null;});
            var service=new CServicePgSiteApi(jdbc,new ObjectMapper(),new PgHookRunner(http),journal);
            boolean completes=scenario.startsWith("complete-")||scenario.equals("fresh-refusal");
            if(scenario.equals("fresh-refusal")) {
                var output=service.exchange(entry,"fixture",Map.of("body","opaque"));assertEquals(503,output.get("status"));assertFalse(output.containsKey("code"));
                verify(complete,never()).execute();
            } else {
                var error=assertThrows(PgHookReceipt.UncertainContinuation.class,()->service.exchange(entry,"fixture",Map.of("body","opaque")),scenario);
                if(scenario.equals("duplicate"))assertNull(error.getCause());else assertNotNull(error.getCause());
                if(scenario.equals("malformed-json"))assertTrue(error.getCause().getClass().getPackageName().startsWith("tools.jackson."));
                else if(scenario.contains("-")&&!scenario.equals("fresh-refusal"))assertSame(primary,error.getCause(),scenario);
            }
            verify(http,times(1)).execute(any(),any());verify(receipt,times(1)).execute();verify(receipt,times(1)).close();
            verify(jdbc,times(completes?4:3)).execute(any(ConnectionCallback.class));
            if(!completes)verify(complete,never()).execute();else if(!scenario.equals("fresh-refusal"))verify(complete,times(1)).execute();
            verify(connection,never()).commit();verify(connection,never()).rollback();
            if(scenario.equals("complete-execute"))assertEquals(1,effects.get());
            if(scenario.startsWith("complete-"))verify(journal).callFailed(isNull(),eq("www"),eq("fixture"),eq("site-api"),same(primary));
        }
    }

    @Test @SuppressWarnings({"unchecked","rawtypes"}) void successfulSiteChainFinishesEachReceiptBeforeClaimingItsChild() throws Exception {
        var jdbc=mock(JdbcTemplate.class);var connection=mock(Connection.class);when(connection.getAutoCommit()).thenReturn(true);
        var start=mock(CallableStatement.class);var claim1=mock(CallableStatement.class);var complete1=mock(CallableStatement.class);
        var claim2=mock(CallableStatement.class);var complete2=mock(CallableStatement.class);var receipt1=mock(CallableStatement.class);var receipt2=mock(CallableStatement.class);
        when(connection.prepareCall("CALL a_call_site_api(?::smallint,?, ?, ?::jsonb, ?, ?::jsonb, ?, ?)")).thenReturn(start,claim1,complete1,claim2,complete2);
        when(connection.prepareCall("CALL a_hook_record_receipt(?,?,?::jsonb,?)")).thenReturn(receipt1,receipt2);
        var mapper=new ObjectMapper();var first=(PgHookProtocol.HttpHook)PgHookProtocol.decode(mapper,PgHookProtocolTests.request());
        var nextId=java.util.UUID.randomUUID();var nextWire=mapper.readTree(PgHookProtocolTests.request());
        ((tools.jackson.databind.node.ObjectNode)nextWire.get("$pg_hook")).put("hook_id",nextId.toString());
        when(start.getObject(8)).thenReturn(PgHookProtocolTests.request());when(complete1.getObject(8)).thenReturn(mapper.writeValueAsString(nextWire));
        var token1=java.util.UUID.fromString("bfae4e45-af0d-4e08-8a63-fab4b00823b7");
        var token2=java.util.UUID.fromString("cfae4e45-af0d-4e08-8a63-fab4b00823b7");
        when(claim1.getObject(8)).thenReturn("{\"ok\":1,\"claimed\":true,\"receipt_token\":\""+token1+"\"}");
        when(claim2.getObject(8)).thenReturn("{\"ok\":1,\"claimed\":true,\"receipt_token\":\""+token2+"\"}");
        when(receipt1.getObject(4)).thenReturn("{\"ok\":1,\"first_receipt\":true}");when(receipt2.getObject(4)).thenReturn("{\"ok\":1,\"first_receipt\":true}");
        var terminal="{\"status\":206,\"headers\":{\"X-Future\":\"kept\"},\"body\":\"unchanged\",\"cookies\":[],\"future\":[null,true]}";
        when(complete2.getObject(8)).thenReturn(terminal);
        var inDatabase=new java.util.concurrent.atomic.AtomicBoolean();var locked=new java.util.concurrent.atomic.AtomicBoolean();
        doAnswer(i->{assertFalse(inDatabase.getAndSet(true));try{return ((ConnectionCallback)i.getArgument(0)).doInConnection(connection);}finally{inDatabase.set(false);}}).when(jdbc).execute(any(ConnectionCallback.class));
        var http=mock(PgHttpHookExecutor.class);when(http.execute(any(),any())).thenAnswer(i->{assertFalse(inDatabase.get());assertFalse(locked.get());return PgHookProtocol.HttpResult.failed(PgHookProtocol.Outcome.UNKNOWN,1);});
        var schema=new EntitySchema();schema.setId("fixture_c");schema.setLocalNumber(3);var entry=new EntityRootEntryPoint();entry.setSchema(schema);
        entry.setId(5320);entry.setSiteId((byte)3);entry.setRequestMode(Enums.RequestMode.www);entry.setDeleted(false);
        try(var versions=mockStatic(ConfigurationVersion.class)) {
            versions.when(()->ConfigurationVersion.selectAndLock(connection,schema)).thenAnswer(i->{assertFalse(locked.getAndSet(true));return true;});
            versions.when(()->ConfigurationVersion.readSelected(connection,5320,false,true)).thenReturn(new ConfigurationVersion.State("7","0","0",null,false));
            versions.when(()->ConfigurationVersion.unlock(connection,"fixture_c")).thenAnswer(i->{assertTrue(locked.getAndSet(false));return null;});
            var result=new CServicePgSiteApi(jdbc,mapper,new PgHookRunner(http),mock(EventJournal.class)).exchange(entry,"fixture",Map.of());
            assertEquals(mapper.readValue(terminal,Map.class),result);assertFalse(result.containsKey("receipt_token"));assertFalse(result.containsKey("first_receipt"));
            var order=inOrder(claim1,http,receipt1,complete1,claim2,receipt2,complete2);
            order.verify(claim1).execute();order.verify(http).execute(any(),any());order.verify(receipt1).execute();order.verify(receipt1).close();
            order.verify(complete1).execute();order.verify(complete1).close();order.verify(claim2).execute();order.verify(http).execute(any(),any());
            order.verify(receipt2).execute();order.verify(receipt2).close();order.verify(complete2).execute();
            verify(receipt1).setObject(1,first.hookId());verify(receipt2).setObject(1,nextId);verify(receipt1).setObject(2,token1);verify(receipt2).setObject(2,token2);
            verify(jdbc,times(7)).execute(any(ConnectionCallback.class));versions.verify(()->ConfigurationVersion.unlock(connection,"fixture_c"),times(7));
            verify(http,times(2)).execute(any(),any());verify(connection,never()).commit();verify(connection,never()).rollback();assertFalse(inDatabase.get());assertFalse(locked.get());
        }
    }

    @Test void deniedSiteClaimReturnsItsHttpRefusalWithoutReceiptOrExternalSend() throws Exception {
        var f=fixture();var hook=PgHookProtocolTests.request();when(f.call.getObject(8)).thenReturn(hook,"{\"status\":409,\"headers\":{},\"body\":\"saved refusal\"}");
        var output=f.service.exchange(f.entry,"fixture",Map.of());assertEquals(409,output.get("status"));assertEquals("saved refusal",output.get("body"));
        verify(f.connection,never()).prepareCall("CALL a_hook_record_receipt(?,?,?::jsonb,?)");verify(f.call,times(2)).execute();
        var runner=(PgHookRunner)org.springframework.test.util.ReflectionTestUtils.getField(f.service,"hooks");
        verifyNoInteractions(org.springframework.test.util.ReflectionTestUtils.getField(runner,"http"));
    }

    @Test void onlyRegisteredActiveServiceModesAreAccepted() throws Exception {
        var f=fixture(); assertTrue(f.service.accepts(f.entry));
        f.entry.setDeleted(true); assertFalse(f.service.accepts(f.entry)); f.entry.setDeleted(false);
        f.entry.setRequestMode(Enums.RequestMode.dba); assertFalse(f.service.accepts(f.entry));
        f.entry.setRequestMode(Enums.RequestMode.dev); assertTrue(f.service.accepts(f.entry));
        f.entry.setRequestMode(Enums.RequestMode.www); assertTrue(f.service.accepts(f.entry));
        f.entry.setRequestMode(Enums.RequestMode.corp); assertTrue(f.service.accepts(f.entry));
        f.entry.setRequestMode(Enums.RequestMode.auth); assertTrue(f.service.accepts(f.entry));
    }
}
