package p.dev;

import jakarta.servlet.AsyncContext;
import jakarta.servlet.AsyncEvent;
import jakarta.servlet.AsyncListener;
import jakarta.servlet.FilterChain;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.test.util.ReflectionTestUtils;
import p.root.ConfigRoot;

import java.io.PrintWriter;
import java.io.StringReader;
import java.io.StringWriter;
import java.time.Duration;
import java.util.UUID;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

class LauncherLifecycleTests {
    private p.root.EventJournal failedJournal() throws java.sql.SQLException {
        var journal = mock(p.root.EventJournal.class);
        doThrow(new java.sql.SQLException("Controlled incomplete journal")).when(journal).close();
        return journal;
    }

    @Test void successfulStopWaitsForAdmissionThenClosesJournalAndHostBeforeBothTrueAck() throws Exception {
        var gate=new LauncherAdmission();var id=UUID.randomUUID().toString();var journal=mock(p.root.EventJournal.class);
        var context=mock(org.springframework.context.ConfigurableApplicationContext.class);
        var fileClosed=new java.util.concurrent.atomic.AtomicBoolean();var hostClosed=new java.util.concurrent.atomic.AtomicBoolean();
        doAnswer(invocation->{assertThat(gate.accepting()).isFalse();assertThat(gate.closeAndAwait(Duration.ZERO)).isTrue();fileClosed.set(true);return null;}).when(journal).close();
        doAnswer(invocation->{assertThat(fileClosed.get()).isTrue();hostClosed.set(true);return null;}).when(context).close();
        var text=new StringWriter();var key="a".repeat(64);var request=UUID.randomUUID().toString();
        new LauncherLifecycle("C:/owned root",id,gate,journal,context).control(new StringReader(
                "HELLO\t"+id+"\t"+key+"\nSTOP\t"+key+"\t"+request+"\n"),new PrintWriter(text){
            @Override public void println(String line) {
                if(line.contains("\"complete\":true")) assertThat(hostClosed.get()).isTrue();
                super.println(line);
            }
        });
        assertThat(text.toString()).contains("\"requestId\":\""+request+"\"", "\"complete\":true,\"journalComplete\":true");
        var order=inOrder(journal,context);order.verify(journal).close();order.verify(context).close();
        verify(journal,times(1)).close();verify(context,times(1)).close();
    }

    @Test void journalFailureCannotCloseHostOrClaimCompletionAndDoesNotLeakFailureData() throws Exception {
        var id=UUID.randomUUID().toString();var context=mock(org.springframework.context.ConfigurableApplicationContext.class);
        var journal=mock(p.root.EventJournal.class);doThrow(new java.sql.SQLException("password=private")).when(journal).close();
        var text=new StringWriter();var key="a".repeat(64);
        new LauncherLifecycle("C:/owned root",id,new LauncherAdmission(),journal,context).control(new StringReader(
                "HELLO\t"+id+"\t"+key+"\nSTOP\t"+key+"\t"+UUID.randomUUID()+"\n"),new PrintWriter(text));
        verifyNoInteractions(context);
        assertThat(text.toString()).contains("journal_drain_unavailable", "\"complete\":false", "\"journalComplete\":false")
                .doesNotContain("password", "private", "\"complete\":true");
    }

    @Test void hostCloseFailureDoesNotInvalidateCompletedJournalOrClaimCompleteStop() throws Exception {
        var id=UUID.randomUUID().toString();var context=mock(org.springframework.context.ConfigurableApplicationContext.class);
        var journal=mock(p.root.EventJournal.class);doThrow(new IllegalStateException("private")).when(context).close();
        var text=new StringWriter();var key="a".repeat(64);
        new LauncherLifecycle("C:/owned root",id,new LauncherAdmission(),journal,context).control(new StringReader(
                "HELLO\t"+id+"\t"+key+"\nSTOP\t"+key+"\t"+UUID.randomUUID()+"\n"),new PrintWriter(text));
        assertThat(text.toString()).contains("host_close_failed", "\"complete\":false", "\"journalComplete\":true")
                .doesNotContain("private", "\"complete\":true");
    }

    @Test void validPrivateStopDrainsAdmissionButNeverClaimsJournalOrClosesTheHost() throws Exception {
        var gate = new LauncherAdmission(); var id = UUID.randomUUID().toString();
        var lifecycle = new LauncherLifecycle("C:/owned root", id, gate, failedJournal(), org.mockito.Mockito.mock(org.springframework.context.ConfigurableApplicationContext.class));
        var output = new StringWriter(); var key = "a".repeat(64);
        lifecycle.control(new StringReader("HELLO\t" + id + "\t" + key + "\nSTOP\t" + key + "\t" + UUID.randomUUID() + "\n"), new PrintWriter(output) {
            @Override public void println(String line) {
                if (line.contains("\"event\":\"admission_closed\"")) assertThat(gate.accepting()).isFalse();
                super.println(line);
            }
        });
        assertThat(gate.accepting()).isFalse();
        assertThat(gate.closeAndAwait(Duration.ZERO)).isTrue();
        assertThat(output.toString()).contains("\"event\":\"ready\"", "\"event\":\"admission_drained\"",
                "\"reason\":\"journal_drain_unavailable\"", "\"complete\":false", "\"journalComplete\":false")
                .doesNotContain(key, "\"complete\":true", "\"journalComplete\":true");
    }

    @Test void invalidHandshakeDoesNotCloseAdmissionOrEchoItsInput() throws Exception {
        var gate = new LauncherAdmission(); var output = new StringWriter();
        new LauncherLifecycle("C:/owned root", UUID.randomUUID().toString(), gate, failedJournal(), org.mockito.Mockito.mock(org.springframework.context.ConfigurableApplicationContext.class))
                .control(new StringReader("untrusted-private-text\n"), new PrintWriter(output));
        assertThat(gate.accepting()).isTrue();
        assertThat(output.toString()).contains("control_refused").doesNotContain("untrusted-private-text", "admission_closed");
    }

    @Test void wrongStopCapabilityDoesNotCloseAdmissionBeforeOwnerEof() throws Exception {
        var gate = new LauncherAdmission(); var id = UUID.randomUUID().toString(); var output = new StringWriter();
        var text = "HELLO\t" + id + "\t" + "a".repeat(64) + "\nSTOP\t" + "b".repeat(64) + "\t" + UUID.randomUUID() + "\n";
        new LauncherLifecycle("C:/owned root", id, gate, failedJournal(), org.mockito.Mockito.mock(org.springframework.context.ConfigurableApplicationContext.class)).control(new StringReader(text), new PrintWriter(output));
        assertThat(output.toString().indexOf("control_refused")).isLessThan(output.toString().indexOf("admission_closed"));
        assertThat(output.toString()).contains("owner_channel_closed").doesNotContain("journal_drain_unavailable", "\"complete\":true");
    }

    @Test void eachExplicitStopEchoesItsOwnRequestAndOwnerEofHasNoCommandId() throws Exception {
        var id = UUID.randomUUID().toString(); var key = "a".repeat(64);
        var first = UUID.randomUUID().toString(); var second = UUID.randomUUID().toString(); var output = new StringWriter();
        new LauncherLifecycle("C:/owned root", id, new LauncherAdmission(), failedJournal(), org.mockito.Mockito.mock(org.springframework.context.ConfigurableApplicationContext.class)).control(new StringReader(
                "HELLO\t" + id + "\t" + key + "\nSTOP\t" + key + "\t" + first + "\nSTOP\t" + key + "\t" + second + "\n"), new PrintWriter(output));
        var mapper = new tools.jackson.databind.ObjectMapper();
        var outcomes = output.toString().lines().map(line -> mapper.readValue(line.substring("TYPESER_CONTROL ".length()), java.util.Map.class))
                .filter(value -> value.get("event").equals("stop_result")).toList();
        assertThat(outcomes).hasSize(3);
        assertThat(outcomes.get(0).get("requestId")).isEqualTo(first);
        assertThat(outcomes.get(1).get("requestId")).isEqualTo(second);
        assertThat(outcomes.get(2)).containsKey("requestId");
        assertThat(outcomes.get(2).get("requestId")).isNull();
        assertThat(outcomes).allSatisfy(value -> {
            assertThat(value.get("complete")).isEqualTo(false);
            assertThat(value.get("journalComplete")).isEqualTo(false);
        });
    }

    @Test void asyncErrorAndTimeoutAreNotCompletionAndRedispatchRetainsTheSameLease() throws Exception {
        var gate = new LauncherAdmission(); var lifecycle = new LauncherLifecycle("C:/owned root", UUID.randomUUID().toString(), gate, failedJournal(), org.mockito.Mockito.mock(org.springframework.context.ConfigurableApplicationContext.class));
        var initial = mock(AsyncContext.class); var next = mock(AsyncContext.class);
        lifecycle.holdAsync(initial, gate.enter());
        var captured = org.mockito.ArgumentCaptor.forClass(AsyncListener.class);
        verify(initial).addListener(captured.capture()); var listener = captured.getValue();
        listener.onError(new AsyncEvent(initial)); listener.onTimeout(new AsyncEvent(initial));
        assertThat(gate.closeAndAwait(Duration.ZERO)).isFalse();
        listener.onStartAsync(new AsyncEvent(next)); verify(next).addListener(listener);
        listener.onComplete(new AsyncEvent(next)); listener.onComplete(new AsyncEvent(next));
        assertThat(gate.closeAndAwait(Duration.ZERO)).isTrue();
    }

    @Test void realHttpFilterRetainsAsyncWorkAndRejectsNewRequestsAfterClosing() throws Exception {
        var gate = new LauncherAdmission(); var lifecycle = new LauncherLifecycle("C:/owned root", UUID.randomUUID().toString(), gate, failedJournal(), org.mockito.Mockito.mock(org.springframework.context.ConfigurableApplicationContext.class));
        var filter = new ConfigRoot(); ReflectionTestUtils.setField(filter, "launcherLifecycle", lifecycle);
        ReflectionTestUtils.setField(filter, "environment", new MockEnvironment().withProperty("test", "true"));
        var request = mock(HttpServletRequest.class); var response = mock(HttpServletResponse.class); var chain = mock(FilterChain.class);
        var async = mock(AsyncContext.class);
        when(request.getRequestURI()).thenReturn("/api/health-status"); when(request.getMethod()).thenReturn("GET");
        when(request.isAsyncStarted()).thenReturn(true); when(request.getAsyncContext()).thenReturn(async);
        filter.doFilter(request, response, chain); verify(chain).doFilter(request, response);
        assertThat(gate.closeAndAwait(Duration.ZERO)).isFalse();
        var denied = mock(FilterChain.class); filter.doFilter(request, response, denied);
        verifyNoInteractions(denied); verify(response).sendError(eq(503), anyString());
        var captured = org.mockito.ArgumentCaptor.forClass(AsyncListener.class); verify(async).addListener(captured.capture());
        captured.getValue().onComplete(new AsyncEvent(async));
        assertThat(gate.closeAndAwait(Duration.ZERO)).isTrue();
    }

    final class SelectedFixture {
        final String root=java.nio.file.Path.of("C:/owned root").toString(),run=UUID.randomUUID().toString(),start=UUID.randomUUID().toString();
        final String key="a".repeat(64),nonce="b".repeat(32);
        final LauncherAdmission gate=new LauncherAdmission();
        final p.root.EventJournal journal=mock(p.root.EventJournal.class);
        final p.root.SelectedStartup source=mock(p.root.SelectedStartup.class);
        final org.springframework.context.ConfigurableApplicationContext context=mock(org.springframework.context.ConfigurableApplicationContext.class);
        final LauncherLifecycle lifecycle=new LauncherLifecycle(root,run,gate,journal,context);
        final p.root.SelectedProcessInput.StartControl control=new p.root.SelectedProcessInput.StartControl(java.nio.file.Path.of(root),run,start,nonce,key);
        final StringWriter output=new StringWriter();
        p.root.SelectedRuntimeDataSource.CloseOutcome component=p.root.SelectedRuntimeDataSource.CloseOutcome.OPEN;
        SelectedFixture(){
            doAnswer(call->{component=p.root.SelectedRuntimeDataSource.CloseOutcome.CLOSED;return null;}).when(source).close();
            when(source.closeOutcome()).thenAnswer(call->component);
        }
        String stop(String request){return "STOP2\t"+key+"\t"+request+"\t"+nonce+"\n";}
        void run(String commands)throws Exception {lifecycle.controlSelected(control,new StringReader(commands),new PrintWriter(output),source);}
        java.util.List<com.fasterxml.jackson.databind.JsonNode> results()throws Exception {
            var mapper=new com.fasterxml.jackson.databind.ObjectMapper();var result=new java.util.ArrayList<com.fasterxml.jackson.databind.JsonNode>();
            for(var line:output.toString().lines().toList()){var value=mapper.readTree(line.substring(16));if(value.get("event").textValue().equals("stop_result2"))result.add(value);}
            return result;
        }
        void incomplete(String request,String reason)throws Exception{
            var values=results();assertThat(values).hasSize(1);var result=values.getFirst();
            assertThat(result.get("version").intValue()).isEqualTo(2);assertThat(result.get("root").textValue()).isEqualTo(root);
            assertThat(result.get("runId").textValue()).isEqualTo(run);assertThat(result.get("nonce").textValue()).isEqualTo(nonce);
            if(request==null)assertThat(result.get("requestId").isNull()).isTrue();else assertThat(result.get("requestId").textValue()).isEqualTo(request);
            assertThat(result.get("complete").booleanValue()).isFalse();assertThat(result.get("phase").textValue()).isEqualTo("incomplete");
            assertThat(result.get("reason").textValue()).isEqualTo(reason);
            assertThat(output.toString()).doesNotContain(key,"PRIVATE-SENTINEL","awaiting_process_exit","\"complete\":true");
        }
    }

    @Test void selectedPositiveResultIsComponentOnlyAndClosesJournalBeforeSourceBeforeContext()throws Exception {
        var f=new SelectedFixture();var request=UUID.randomUUID().toString();
        doAnswer(call->{assertThat(f.gate.accepting()).isFalse();assertThat(f.gate.closeAndAwait(Duration.ZERO)).isTrue();verify(f.source,never()).close();return null;}).when(f.journal).close();
        doAnswer(call->{assertThat(f.component).isEqualTo(p.root.SelectedRuntimeDataSource.CloseOutcome.CLOSED);return null;}).when(f.context).close();
        f.run(f.stop(request));
        var order=inOrder(f.journal,f.source,f.context);order.verify(f.journal).close();order.verify(f.source).close();order.verify(f.context).close();
        var result=f.results().getFirst();
        assertThat(result.get("requestId").textValue()).isEqualTo(request);assertThat(result.get("nonce").textValue()).isEqualTo(f.nonce);
        assertThat(result.get("version").intValue()).isEqualTo(2);assertThat(result.get("complete").booleanValue()).isFalse();
        assertThat(result.get("phase").textValue()).isEqualTo("awaiting_process_exit");assertThat(result.get("journalComplete").booleanValue()).isTrue();
        assertThat(result.get("poolComponent").textValue()).isEqualTo("closed");assertThat(result.get("contextCloseReturned").booleanValue()).isTrue();
        assertThat(f.output.toString()).doesNotContain(f.key,"\"complete\":true","owned_process_exit");
    }

    @Test void selectedStopWaitsForTheRealAdmittedLeaseBeforeAnyJournalOrSourceClose()throws Exception {
        var f=new SelectedFixture();var lease=f.gate.enter();var closed=new java.util.concurrent.CountDownLatch(1);
        var writer=new PrintWriter(f.output){@Override public void println(String value){super.println(value);if(value.contains("admission_closed2"))closed.countDown();}};
        try(var worker=java.util.concurrent.Executors.newSingleThreadExecutor()){
            try{
                var pending=worker.submit(()->{try{f.lifecycle.controlSelected(f.control,new StringReader(f.stop(UUID.randomUUID().toString())),writer,f.source);}catch(Exception error){throw new AssertionError(error);}});
                assertThat(closed.await(3,java.util.concurrent.TimeUnit.SECONDS)).isTrue();assertThat(f.gate.accepting()).isFalse();
                verify(f.journal,never()).close();verify(f.source,never()).close();assertThat(pending.isDone()).isFalse();
                lease.close();pending.get(5,java.util.concurrent.TimeUnit.SECONDS);
                assertThat(f.results().getFirst().get("phase").textValue()).isEqualTo("awaiting_process_exit");
            }finally{lease.close();}
        }
    }

    @Test void selectedJournalFailureIsTerminalAndCannotReplayWithAnotherRequest()throws Exception {
        var f=new SelectedFixture();var request=UUID.randomUUID().toString();var second=UUID.randomUUID().toString();
        doThrow(new java.sql.SQLException("PRIVATE-SENTINEL")).when(f.journal).close();
        var reader=new StringReader(f.stop(request)+f.stop(second));
        f.lifecycle.controlSelected(f.control,reader,new PrintWriter(f.output),f.source);
        f.incomplete(request,"journal_drain_unavailable");
        verify(f.journal,times(1)).close();verify(f.source,never()).close();verify(f.context,never()).close();
        assertThat(new java.io.BufferedReader(reader).readLine()).isEqualTo(f.stop(second).stripTrailing());
    }

    @Test void selectedSourceUnconfirmedCannotCloseContextOrBecomePositive()throws Exception {
        var f=new SelectedFixture();var request=UUID.randomUUID().toString();
        doAnswer(call->{f.component=p.root.SelectedRuntimeDataSource.CloseOutcome.CLOSE_UNCONFIRMED;return null;}).when(f.source).close();
        f.run(f.stop(request));f.incomplete(request,"source_close_unconfirmed");
        assertThat(f.results().getFirst().get("journalComplete").booleanValue()).isTrue();
        assertThat(f.results().getFirst().get("poolComponent").textValue()).isEqualTo("unconfirmed");
        verify(f.context,never()).close();verify(f.source,times(1)).close();
    }

    @Test void selectedSourceThrowIsIncompleteAndContainsNoPrivateCause()throws Exception {
        var f=new SelectedFixture();var request=UUID.randomUUID().toString();
        doThrow(new IllegalStateException("PRIVATE-SENTINEL")).when(f.source).close();
        f.run(f.stop(request));f.incomplete(request,"source_close_failed");verify(f.context,never()).close();
    }

    @Test void selectedContextThrowPreservesJournalAndSourceOutcomesWithoutClaimingReturnedClose()throws Exception {
        var f=new SelectedFixture();var request=UUID.randomUUID().toString();
        doThrow(new IllegalStateException("PRIVATE-SENTINEL")).when(f.context).close();
        f.run(f.stop(request));f.incomplete(request,"host_close_failed");
        var result=f.results().getFirst();assertThat(result.get("journalComplete").booleanValue()).isTrue();
        assertThat(result.get("poolComponent").textValue()).isEqualTo("closed");assertThat(result.get("contextCloseReturned").booleanValue()).isFalse();
    }

    @Test void selectedLateCleanupFromContextDestructionCannotBeHiddenByReturnedClose()throws Exception {
        var f=new SelectedFixture();var request=UUID.randomUUID().toString();
        doAnswer(call->{f.component=p.root.SelectedRuntimeDataSource.CloseOutcome.CLOSE_UNCONFIRMED;return null;}).when(f.context).close();
        f.run(f.stop(request));f.incomplete(request,"source_close_unconfirmed");
        assertThat(f.results().getFirst().get("contextCloseReturned").booleanValue()).isTrue();
        assertThat(f.results().getFirst().get("poolComponent").textValue()).isEqualTo("unconfirmed");
    }

    @Test void selectedEofDrainsComponentsButHasNoStopRequestOrSuccessfulPhase()throws Exception {
        var f=new SelectedFixture();f.run("");f.incomplete(null,"owner_channel_closed");
        verify(f.journal).close();verify(f.source).close();verify(f.context).close();
        assertThat(f.results().getFirst().get("contextCloseReturned").booleanValue()).isTrue();
    }

    @Test void selectedReadFailureDrainsOwnedComponentsAndThrowsOnlyFixedChannelError()throws Exception {
        var f=new SelectedFixture();
        var reader=new java.io.Reader(){public int read(char[] c,int o,int n)throws java.io.IOException{throw new java.io.IOException("PRIVATE-SENTINEL");}public void close(){}};
        assertThatThrownBy(()->f.lifecycle.controlSelected(f.control,reader,new PrintWriter(f.output),f.source)).hasMessage("selected_control_failed").hasNoCause();
        f.incomplete(null,"owner_channel_failed");verify(f.context).close();verify(f.source).close();
    }

    @Test void selectedInterruptedAdmissionCannotReachJournalOrSourceClose()throws Exception {
        var f=new SelectedFixture();var request=UUID.randomUUID().toString();var lease=f.gate.enter();
        try{Thread.currentThread().interrupt();f.run(f.stop(request));assertThat(Thread.currentThread().isInterrupted()).isTrue();}
        finally{Thread.interrupted();lease.close();}
        f.incomplete(request,"admission_wait_interrupted");verify(f.journal,never()).close();verify(f.source,never()).close();verify(f.context,never()).close();
    }

    @Test void selectedOutputFailureStillClosesOwnedComponentsAndNeverWritesPositiveResult()throws Exception {
        var f=new SelectedFixture();
        var output=new PrintWriter(f.output){@Override public void println(String line){if(line.contains("admission_closed2"))setError();else super.println(line);}};
        assertThatThrownBy(()->f.lifecycle.controlSelected(f.control,new StringReader(f.stop(UUID.randomUUID().toString())),output,f.source))
                .hasMessage("selected_control_failed").hasNoCause();
        verify(f.journal).close();verify(f.source).close();verify(f.context).close();
        assertThat(f.output.toString()).doesNotContain("awaiting_process_exit","\"complete\":true",f.key);
    }

    @org.junit.jupiter.params.ParameterizedTest
    @org.junit.jupiter.params.provider.ValueSource(strings={"capability","nonce","stale","run","v1","partial","nonascii","overlong"})
    void selectedInvalidCommandCannotBeUpgradedByALaterValidStop(String kind)throws Exception {
        var f=new SelectedFixture();var request=UUID.randomUUID().toString();var invalid=f.stop(request);boolean malformed=false;
        switch(kind){
            case "capability"->invalid=invalid.replace(f.key,"c".repeat(64));
            case "nonce"->invalid=invalid.replace(f.nonce,"c".repeat(32));
            case "stale"->invalid=f.stop(f.start);
            case "run"->invalid=f.stop(f.run);
            case "v1"->invalid="STOP\t"+f.key+"\t"+request+"\n";
            case "partial"->{invalid=invalid.stripTrailing();malformed=true;}
            case "nonascii"->{invalid="STOPé\n";malformed=true;}
            case "overlong"->{invalid="x".repeat(513)+"\n";malformed=true;}
        }
        if(malformed){
            var line=invalid;
            assertThatThrownBy(()->f.run(line)).hasMessage("selected_control_failed").hasNoCause();
            f.incomplete(null,"owner_channel_failed");
        }else{
            f.run(invalid+f.stop(request));f.incomplete(request,"invalid_control");
            assertThat(f.output.toString()).contains("control_refused2");
        }
        verify(f.journal,times(1)).close();verify(f.source,times(1)).close();verify(f.context,times(1)).close();
    }

    @Test void selectedModeRequiresTheActualContextAndOnlyStartsOnce()throws Exception {
        var f=new SelectedFixture();when(f.context.getBean(LauncherLifecycle.class)).thenReturn(f.lifecycle);
        when(f.context.getBean(p.root.SelectedStartup.class)).thenReturn(f.source);
        LauncherLifecycle.startSelected(f.context,f.control,new StringReader(f.stop(UUID.randomUUID().toString())),new PrintWriter(f.output),f.source);
        assertThatThrownBy(()->LauncherLifecycle.startSelected(f.context,f.control,new StringReader(""),new PrintWriter(f.output),f.source))
                .hasMessage("selected_control_owner_mismatch");
        verify(f.journal,times(1)).close();verify(f.context,times(1)).close();
    }
}
