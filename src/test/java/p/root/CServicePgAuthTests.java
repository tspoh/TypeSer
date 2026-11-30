package p.root;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.postgresql.util.PSQLWarning;
import org.postgresql.util.ServerErrorMessage;
import org.springframework.jdbc.core.ConnectionCallback;
import org.springframework.jdbc.core.JdbcTemplate;
import tools.jackson.databind.ObjectMapper;

import java.nio.file.Path;
import java.sql.CallableStatement;
import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.time.OffsetDateTime;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

class CServicePgAuthTests {
    @TempDir Path root;
    private record Fixture(CServicePgAuth service, EventJournal journal, FileJournal.Source source,
                           Connection connection, CallableStatement call, EntityRootEntryPoint point) {}

    @SuppressWarnings({"rawtypes","unchecked"})
    private Fixture fixture() throws Exception {
        var connection=mock(Connection.class);when(connection.getAutoCommit()).thenReturn(true);
        var identity=mock(Statement.class);var row=mock(ResultSet.class);
        when(connection.createStatement()).thenReturn(identity);when(identity.executeQuery(anyString())).thenReturn(row);
        when(row.next()).thenReturn(true,false);when(row.getLong(1)).thenReturn(8L);when(row.getString(2)).thenReturn("42");
        var call=mock(CallableStatement.class);when(connection.prepareCall(anyString())).thenReturn(call);
        when(call.getObject(4)).thenReturn("{\"ok\":1,\"msg\":[\"ordinary user message\"],\"future\":{\"ref\":\"unchanged\"}}");
        var jdbc=mock(JdbcTemplate.class);
        doAnswer(invocation->((ConnectionCallback)invocation.getArgument(0)).doInConnection(connection)).when(jdbc).execute(any(ConnectionCallback.class));
        var schema=mock(EntitySchema.class);when(schema.getId()).thenReturn("empty");
        var point=new EntityRootEntryPoint();point.setSchema(schema);point.setSiteId((byte)1);point.setId(5210);point.setRequestMode(Enums.RequestMode.auth);
        var journal=new EventJournal(root);
        return new Fixture(new CServicePgAuth(jdbc,new ObjectMapper(),journal),journal,new FileJournal.Source("8","42","empty"),connection,call,point);
    }

    private PSQLWarning notice(String json) { return new PSQLWarning(new ServerErrorMessage("SNOTICE\0CT2L01\0M"+json+"\0\0")); }
    private JournalProtocol.Event event() {
        return new JournalProtocol.Event(new JournalProtocol.Context("empty"),UUID.randomUUID(),OffsetDateTime.parse("2026-11-03T12:00:00-05:00"),
                "fixture.authentication",3,null,null,"","",null,"",null,"explicit registration",null,null,"auth",null,"auth_context");
    }

    @Test void successfulAuthDrainsBeforeCloseAndKeepsUserMessagesSeparate() throws Exception {
        var f=fixture();var event=event();when(f.call.getWarnings()).thenReturn(notice(new JournalProtocol().encode(event)));
        var value=f.service.call(new PgRequest("auth_context",Map.of()),f.point);
        assertThat(value).containsEntry("ok",1).containsEntry("future",Map.of("ref","unchanged"));
        assertThat(value.get("msg")).isEqualTo(java.util.List.of("ordinary user message"));
        var order=inOrder(f.call);order.verify(f.call).execute();order.verify(f.call).getWarnings();order.verify(f.call).clearWarnings();order.verify(f.call).close();
        verify(f.connection,never()).commit();verify(f.connection,never()).rollback();verify(f.connection,never()).setAutoCommit(anyBoolean());
        f.journal.close();try(var file=new FileJournal(root,f.source)){assertThat(file.read()).extracting(FileJournal.Receipt::event).containsExactly(event);}
    }

    @Test void failedPgCallRetainsOriginalExceptionAndPreviouslyAvailableNoticeWithoutRetry() throws Exception {
        var f=fixture();var primary=new SQLException("private query password=secret","23505");
        when(f.call.execute()).thenThrow(primary);when(f.call.getWarnings()).thenReturn(notice(new JournalProtocol().encode(event())));
        var closeFailure=new SQLException("controlled close failure","08006");doThrow(closeFailure).when(f.call).close();
        assertThat(catchThrowable(()->f.service.call(new PgRequest("auth_context",Map.of()),f.point))).isSameAs(primary);
        assertThat(primary.getSuppressed()).containsExactly(closeFailure);
        verify(f.call,times(1)).execute();verify(f.connection,times(1)).createStatement();verify(f.call).close();
        verify(f.connection,never()).commit();verify(f.connection,never()).rollback();f.journal.close();
        try(var file=new FileJournal(root,f.source)){
            var events=file.read();assertThat(events).hasSize(2);
            assertThat(events.getLast().event().comment()).contains("23505").doesNotContain("private","password","secret");
        }
    }

    @org.junit.jupiter.params.ParameterizedTest
    @org.junit.jupiter.params.provider.ValueSource(strings={"prepare","bind","close"})
    void wholeJdbcPhaseFailureProducesOneErrorEventWithOriginalException(String stage) throws Exception {
        var f=fixture();var primary=new SQLException("private phase data password=secret","08006");
        if(stage.equals("prepare")) when(f.connection.prepareCall(anyString())).thenThrow(primary);
        if(stage.equals("bind")) doThrow(primary).when(f.call).setByte(1,(byte)1);
        if(stage.equals("close")) doThrow(primary).when(f.call).close();
        assertThat(catchThrowable(()->f.service.call(new PgRequest("auth_context",Map.of()),f.point))).isSameAs(primary);
        verify(f.connection,times(1)).prepareCall(anyString());
        if(stage.equals("prepare")) verifyNoInteractions(f.call);
        else {
            var order=inOrder(f.call);order.verify(f.call).getWarnings();order.verify(f.call).clearWarnings();order.verify(f.call).close();
            verify(f.call,times(stage.equals("close")?1:0)).execute();
        }
        f.journal.close();try(var file=new FileJournal(root,f.source)){
            var events=file.read();assertThat(events).hasSize(1);
            assertThat(events.getFirst().event().event()).isEqualTo("_$PerformError$_");
            assertThat(events.getFirst().event().comment()).contains("08006").doesNotContain("private","password","secret");
        }
        verify(f.connection,never()).commit();verify(f.connection,never()).rollback();
    }

    @Test void malformedNoticeFailsJournalButDoesNotTurnSuccessfulAuthIntoSqlFailure() throws Exception {
        var f=fixture();when(f.call.getWarnings()).thenReturn(notice("malformed private payload"));
        var response=f.service.call(new PgRequest("auth_context",Map.of()),f.point);
        assertThat(response).containsEntry("ok",1).containsKey("future").doesNotContainKey("er");
        verify(f.call,times(1)).execute();verify(f.connection,never()).rollback();
        assertThatThrownBy(f.journal::close).isInstanceOf(SQLException.class).hasMessage("Event journal close incomplete");
        try(var file=new FileJournal(root,f.source)){assertThat(file.read()).isEmpty();}
    }

    @Test void unavailableSourceIsInfrastructureFailureBeforeAuthCall() throws Exception {
        var f=fixture();when(f.connection.createStatement()).thenThrow(new SQLException("private source details","42501"));
        assertThatThrownBy(()->f.service.call(new PgRequest("auth_context",Map.of()),f.point))
                .isInstanceOf(SQLException.class).hasMessage("Event journal preparation failed");
        verify(f.connection,never()).prepareCall(anyString());verifyNoInteractions(f.call);
        assertThatThrownBy(f.journal::close).isInstanceOf(SQLException.class);
    }
}
