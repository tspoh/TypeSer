package p.root;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.postgresql.util.PSQLWarning;
import org.postgresql.util.ServerErrorMessage;

import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.SQLWarning;
import java.sql.Statement;
import java.time.OffsetDateTime;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

class EventJournalTests {
    @TempDir Path root;

    @Test void configuredDirectoryWorksWithoutCheckoutAndSurvivesReopen() throws Exception {
        var source = new FileJournal.Source("8", "42", "empty");
        var event = event("empty", "mounted");
        try (var journal = new EventJournal(root.toString())) {
            assertThat(journal.prepare(identity(8, "42"), "empty")).isEqualTo(source);
            var statement = mock(Statement.class);
            when(statement.getWarnings()).thenReturn(notice(new JournalProtocol().encode(event)));
            journal.drain(source, statement, null);
        }
        try (var reopened = FileJournal.inDirectory(root, source)) {
            assertThat(reopened.read()).extracting(FileJournal.Receipt::event).containsExactly(event);
        }
        assertThat(root.resolve(".local")).doesNotExist();
        assertThatIllegalArgumentException().isThrownBy(() -> new EventJournal("relative"));
    }

    private Connection identity(long system, String database) throws Exception {
        var connection=mock(Connection.class);var statement=mock(Statement.class);var row=mock(ResultSet.class);
        when(connection.createStatement()).thenReturn(statement);when(statement.executeQuery(anyString())).thenReturn(row);
        when(row.next()).thenReturn(true,false);when(row.getLong(1)).thenReturn(system);when(row.getString(2)).thenReturn(database);
        return connection;
    }

    private JournalProtocol.Event event(String schema, String comment) {
        return new JournalProtocol.Event(new JournalProtocol.Context(schema),UUID.randomUUID(),OffsetDateTime.parse("2026-11-03T12:00:00-05:00"),
                "fixture.notice",3,null,null,"","",UUID.randomUUID(),"после", "до",comment,null,null,"dev",null,"view");
    }

    private PSQLWarning notice(String json) {
        return new PSQLWarning(new ServerErrorMessage("SЗАМЕЧАНИЕ\0CT2L01\0M"+json+"\0\0"));
    }

    @Test void completeChainIsWrittenToRealFileAndReopensWithoutHistoryCache() throws Exception {
        var journal=new EventJournal(root);var connection=identity(-1,"42");var source=journal.prepare(connection,"empty");
        assertThat(source.systemIdentifier()).isEqualTo("18446744073709551615");
        var first=event("empty","first\nline");var second=event("empty","second");var codec=new JournalProtocol();
        var chain=notice(codec.encode(first));var foreign=new SQLWarning("foreign private diagnostic","01000");
        chain.setNextWarning(foreign);foreign.setNextWarning(notice(codec.encode(second)));
        var statement=mock(Statement.class);when(statement.getWarnings()).thenReturn(chain);
        journal.drain(source,statement,null);
        verify(statement).clearWarnings();journal.close();
        try(var file=new FileJournal(root,source)) {
            assertThat(file.read()).extracting(FileJournal.Receipt::event).containsExactly(first,second);
        }
        verify(connection,never()).commit();verify(connection,never()).rollback();verify(connection,never()).setAutoCommit(anyBoolean());
    }

    @Test void noticeAndPrimaryErrorUseSameFileWithoutAnotherPgCallOrRawErrorData() throws Exception {
        var journal=new EventJournal(root);var connection=identity(8,"42");var source=journal.prepare(connection,"empty");
        var statement=mock(Statement.class);var own=event("empty","already received");
        when(statement.getWarnings()).thenReturn(notice(new JournalProtocol().encode(own)));
        var primary=new SQLException("SELECT secret FROM customers password=cookie", "23505");
        clearInvocations(connection);
        journal.drain(source,statement,primary); journal.callFailed(source,"dev","custom_trigger","runtime",primary);
        assertThat(primary.getSuppressed()).isEmpty();verifyNoInteractions(connection);journal.close();
        try(var file=new FileJournal(root,source)) {
            var entries=file.read();assertThat(entries).hasSize(2);assertThat(entries.getFirst().event()).isEqualTo(own);
            var error=entries.getLast().event();assertThat(error.event()).isEqualTo("_$PerformError$_");
            assertThat(error.comment()).contains("stage=runtime", "java.sql.SQLException", "23505").doesNotContain("SELECT","secret","password","cookie");
            assertThat(error.realUserRef()).isNull();assertThat(error.currentUserRef()).isNull();assertThat(error.sessionId()).isNull();
            assertThat(error.eventId().toString()).endsWith("f830");
        }
    }

    @ParameterizedTest @ValueSource(strings={"malformed","get","clear","error"})
    void everyDrainFailureIncludingBeforePersistPreventsCompleteClose(String kind) throws Exception {
        var journal=new EventJournal(root);var source=journal.prepare(identity(8,"42"),"empty");var statement=mock(Statement.class);
        if(kind.equals("malformed")) when(statement.getWarnings()).thenReturn(notice("not JSON password=secret"));
        if(kind.equals("get")) when(statement.getWarnings()).thenThrow(new SQLException("secret","XX000"));
        if(kind.equals("error")) when(statement.getWarnings()).thenThrow(new AssertionError("secret"));
        if(kind.equals("clear")) {
            when(statement.getWarnings()).thenReturn(notice(new JournalProtocol().encode(event("empty","persisted"))));
            doThrow(new SQLException("secret","XX000")).when(statement).clearWarnings();
        }
        var business=Map.of("ok",1,"ref","unchanged");
        journal.drain(source,statement,null);
        assertThat(business).containsEntry("ok",1).containsEntry("ref","unchanged");
        assertThatThrownBy(journal::close).isInstanceOf(SQLException.class).hasMessage("Event journal close incomplete")
                .satisfies(error->assertThat(error.getCause().getMessage()).doesNotContain("secret","password"));
        assertThatThrownBy(journal::close).isInstanceOf(SQLException.class);
        try(var file=new FileJournal(root,source)) {assertThat(file.read()).hasSize(kind.equals("clear")?1:0);}
    }

    @Test void secondaryFailureDoesNotReplacePrimaryAndDisablesPreparationWithoutRetry() throws Exception {
        var journal=new EventJournal(root);var source=journal.prepare(identity(8,"42"),"empty");var statement=mock(Statement.class);
        var primary=new SQLException("primary","23505");var secondary=new SQLException("clear failed","XX000");
        doThrow(secondary).when(statement).clearWarnings();
        journal.drain(source,statement,primary); journal.callFailed(source,"dev","view","runtime",primary);
        assertThat(primary.getSuppressed()).contains(secondary);
        var another=mock(Connection.class);
        assertThatThrownBy(()->journal.prepare(another,"empty")).isInstanceOf(SQLException.class).hasMessage("Event journal preparation failed");
        verifyNoInteractions(another);assertThatThrownBy(journal::close).isInstanceOf(SQLException.class);
    }

    @Test void preparationFailureHasNoInventedSourceAndNeverBeginsBusiness() throws Exception {
        var journal=new EventJournal(root);var connection=mock(Connection.class);
        when(connection.createStatement()).thenThrow(new SQLException("private query and password","42501"));
        assertThatThrownBy(()->journal.prepare(connection,"empty")).isInstanceOf(SQLException.class)
                .hasMessage("Event journal preparation failed").satisfies(error->assertThat(error.getMessage()).doesNotContain("password"));
        verify(connection,never()).prepareCall(anyString());verify(connection,never()).commit();verify(connection,never()).rollback();
        assertThat(Files.exists(root.resolve(".local/journal"))).isFalse();
        assertThatThrownBy(journal::close).isInstanceOf(SQLException.class);
    }

    @Test void sourceMismatchAndSecondWriterDoNotAdoptAnotherDatabaseOrWriter() throws Exception {
        var first=new EventJournal(root);var source=first.prepare(identity(8,"42"),"empty");
        var second=new EventJournal(root);
        assertThatThrownBy(()->second.prepare(identity(8,"42"),"empty")).isInstanceOf(SQLException.class);
        assertThatThrownBy(second::close).isInstanceOf(SQLException.class);
        var statement=mock(Statement.class);when(statement.getWarnings()).thenReturn(notice(new JournalProtocol().encode(event("demo","foreign schema"))));
        first.drain(source,statement,null);
        assertThatThrownBy(first::close).isInstanceOf(SQLException.class);
        try(var file=new FileJournal(root,source)){assertThat(file.read()).isEmpty();}
    }

    @Test void separateSourcesAndSchemasKeepIndependentSequencesAndCloseNormally() throws Exception {
        var journal=new EventJournal(root);
        var sources=java.util.List.of(journal.prepare(identity(8,"42"),"empty"),journal.prepare(identity(8,"42"),"demo"),journal.prepare(identity(8,"43"),"empty"));
        for(var source:sources) journal.outcome(source,"dba","conf-save","fixture.final","conf-save",true,null);
        journal.close();journal.close();
        for(var source:sources)try(var file=new FileJournal(root,source)){
            assertThat(file.read()).hasSize(1);assertThat(file.read().getFirst().sequence()).isEqualTo(1);
            assertThat(file.read().getFirst().event().context().schema()).isEqualTo(source.schema());
        }
    }

    @Test void failedFinalAppendDoesNotChangeCommittedBusinessAndMakesOwnerCloseIncomplete() throws Exception {
        var journal=new EventJournal(root);var connection=identity(8,"42");var source=journal.prepare(connection,"empty");
        @SuppressWarnings("unchecked") var writers=(Map<FileJournal.Source,FileJournal>)org.springframework.test.util.ReflectionTestUtils.getField(journal,"writers");
        writers.get(source).close(); // Controlled file unavailability after the business commit.
        clearInvocations(connection);var committed=Map.of("ok",1,"publication_outcome","committed");
        journal.outcome(source,"dba","conf-save","_$InfoBase$_.DBConfigUpdate","conf-save",true,null);
        assertThat(committed).containsEntry("ok",1).containsEntry("publication_outcome","committed");verifyNoInteractions(connection);
        assertThatThrownBy(journal::close).isInstanceOf(SQLException.class);
    }

    @Test void producerAndBusinessBoundarySourceChecksDoNotClaimLivePgAcceptance() throws Exception {
        var producer=Files.readString(Path.of("src/sql/runtime/1300-event-log.sql"));
        assertThat(producer).contains("'protocol', 'typeser.event-log'", "ERRCODE = 'T2L01'", "SET client_min_messages = NOTICE", "a_uuid_v7('f830'")
                .doesNotContain("pg_logical_emit_message", "a_event_log_finish", "in_transactional", "transaction_status", "pg_replication_slots");
        var core=Files.readString(Path.of("src/sql/runtime/2000-core-f.sql"));
        assertThat(core).containsPattern("(?s)\\bEXCEPTION\\s+WHEN\\s+SQLSTATE\\s+'R1001'")
                .contains("in_actual_ref, '', audit_presentation, 3::smallint, audit_presentation_before")
                .doesNotContain("audit_event_id", "a_event_log_finish");
        assertThat(core.indexOf("in_actual_ref := data_ref;")).isLessThan(core.lastIndexOf("PERFORM a_event_log_emit"));
        var entry=Files.readString(Path.of("src/sql/runtime/0800-entry-point.sql"));
        assertThat(entry).contains("IF NOT in_atomic THEN rollback; END IF;", "ELSIF ctx.proc = 'custom_trigger' THEN");
        assertThat(Files.readString(Path.of("src/sql/runtime/1400-runtime-hooks.sql"))).contains("EXCEPTION WHEN others THEN");
    }
}
