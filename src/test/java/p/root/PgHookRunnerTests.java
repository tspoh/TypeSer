package p.root;

import org.junit.jupiter.api.Test;
import tools.jackson.databind.ObjectMapper;
import java.util.Map;
import java.util.UUID;
import static org.mockito.Mockito.*;
import static org.junit.jupiter.api.Assertions.*;

class PgHookRunnerTests {
    private static PgHookProtocol.Terminal admittedClaim() {
        return new PgHookProtocol.Terminal(Map.of("ok",1,"claimed",true,"receipt_token","bfae4e45-af0d-4e08-8a63-fab4b00823b7"));
    }
    @Test void remainingChainTimeCapsTheNextHttpTimeout() {
        var http = mock(PgHttpHookExecutor.class); var continuation = mock(PgHookRunner.Continuation.class);
        var hook = (PgHookProtocol.HttpHook) PgHookProtocol.decode(new ObjectMapper(), PgHookProtocolTests.request());
        var clock = new java.util.concurrent.atomic.AtomicLong();
        when(continuation.claim(hook)).thenAnswer(i -> { clock.set(89_950_000_000L); return admittedClaim(); });
        when(http.execute(any(),any())).thenAnswer(i -> {
            PgHookProtocol.HttpRequest request = i.getArgument(0);
            assertEquals(50,request.timeoutMs());
            assertEquals(hook.payload().body(),request.body());
            return PgHookProtocol.HttpResult.failed(PgHookProtocol.Outcome.UNKNOWN,50);
        });
        when(continuation.complete(any(),any())).thenReturn(new PgHookProtocol.Terminal(Map.of("ok",0)));
        assertEquals(0,new PgHookRunner(http,clock::get).run(hook,new PgHookRunner.Authority("fixture",1,(byte)1,"corp"),continuation).get("ok"));
        verify(http,times(1)).execute(any(),any());
    }
    @Test void expiryWhileClaimingNeverSendsHttp() {
        var http = mock(PgHttpHookExecutor.class); var continuation = mock(PgHookRunner.Continuation.class);
        var hook = (PgHookProtocol.HttpHook) PgHookProtocol.decode(new ObjectMapper(), PgHookProtocolTests.request());
        var clock = new java.util.concurrent.atomic.AtomicLong();
        when(continuation.claim(hook)).thenAnswer(i -> { clock.set(90_000_000_000L); return admittedClaim(); });
        assertThrows(IllegalStateException.class,()->new PgHookRunner(http,clock::get).run(hook,new PgHookRunner.Authority("fixture",1,(byte)1,"corp"),continuation));
        verifyNoInteractions(http);
    }
    @Test void ordinaryTerminalNeverUsesExecutorOrContinuation() {
        var http = mock(PgHttpHookExecutor.class); var continuation = mock(PgHookRunner.Continuation.class);
        Map<String,Object> value = Map.of("ok",1,"data",Map.of("future",true));
        assertSame(value, new PgHookRunner(http).run(new PgHookProtocol.Terminal(value), null, continuation));
        verifyNoInteractions(http, continuation);
    }
    @Test void claimPrecedesHttpAndReceiptReturnsToSameDispatcher() {
        var http = mock(PgHttpHookExecutor.class); var continuation = mock(PgHookRunner.Continuation.class);
        var hook = (PgHookProtocol.HttpHook) PgHookProtocol.decode(new ObjectMapper(), PgHookProtocolTests.request());
        var authority = new PgHookRunner.Authority("independent_fixture",1,(byte)1,"corp");
        var raw = new PgHookProtocol.HttpResult("response",429,java.util.List.of(),"AP8K",12);
        when(continuation.claim(hook)).thenReturn(admittedClaim()); when(http.execute(hook.payload(),authority)).thenReturn(raw);
        when(continuation.complete(hook,raw)).thenReturn(new PgHookProtocol.Terminal(Map.of("ok",1,"data","raw accepted by PG")));
        assertEquals(1,new PgHookRunner(http).run(hook,authority,continuation).get("ok"));
        var order = inOrder(continuation,http); order.verify(continuation).claim(hook); order.verify(http).execute(hook.payload(),authority);
        order.verify(continuation).complete(hook,raw); verifyNoMoreInteractions(http);
    }
    @Test void duplicateClaimAndReissuedGuidNeverResend() {
        var http = mock(PgHttpHookExecutor.class); var continuation = mock(PgHookRunner.Continuation.class);
        var hook = (PgHookProtocol.HttpHook) PgHookProtocol.decode(new ObjectMapper(), PgHookProtocolTests.request());
        var authority = new PgHookRunner.Authority("independent_fixture",1,(byte)1,"corp");
        Map<String,Object> refusal = Map.of("ok",0,"claimed",false,"code","hook_uncertain","er","No automatic retry is permitted.");
        when(continuation.claim(hook)).thenReturn(new PgHookProtocol.Terminal(refusal));
        assertSame(refusal,new PgHookRunner(http).run(hook,authority,continuation));
        verifyNoInteractions(http);
        when(continuation.claim(hook)).thenReturn(admittedClaim());
        var raw = PgHookProtocol.HttpResult.failed(PgHookProtocol.Outcome.UNKNOWN,10);
        when(http.execute(hook.payload(),authority)).thenReturn(raw); when(continuation.complete(hook,raw)).thenReturn(hook);
        assertThrows(IllegalStateException.class, () -> new PgHookRunner(http).run(hook,authority,continuation));
        verify(http,times(1)).execute(hook.payload(),authority);
    }
    @Test void chainLimitRejectsFifthEffect() {
        var http = mock(PgHttpHookExecutor.class); var continuation = mock(PgHookRunner.Continuation.class);
        var seed = (PgHookProtocol.HttpHook) PgHookProtocol.decode(new ObjectMapper(), PgHookProtocolTests.request());
        when(continuation.claim(any())).thenReturn(admittedClaim());
        when(http.execute(any(),any())).thenReturn(PgHookProtocol.HttpResult.failed(PgHookProtocol.Outcome.NOT_SENT,0));
        when(continuation.complete(any(),any())).thenAnswer(i -> new PgHookProtocol.HttpHook(UUID.randomUUID(),seed.operationId(),seed.payload()));
        assertThrows(IllegalStateException.class, () -> new PgHookRunner(http).run(seed,new PgHookRunner.Authority("fixture",1,(byte)1,"corp"),continuation));
        verify(http,times(4)).execute(any(),any());
    }
    @Test void claimLostAfterCompletionReturnsPgTerminalWithoutHttpOrReceipt() {
        var http = mock(PgHttpHookExecutor.class); var continuation = mock(PgHookRunner.Continuation.class);
        var hook = (PgHookProtocol.HttpHook) PgHookProtocol.decode(new ObjectMapper(),PgHookProtocolTests.request());
        Map<String,Object> terminal = Map.of("ok",1,"data",Map.of("replayed",true),"configuration_version","7","future",java.util.List.of(true));
        when(continuation.claim(hook)).thenReturn(new PgHookProtocol.Terminal(terminal));
        assertSame(terminal,new PgHookRunner(http).run(hook,new PgHookRunner.Authority("fixture",1,(byte)1,"corp"),continuation));
        verifyNoInteractions(http); verify(continuation,never()).complete(any(),any());
    }
    @Test void completionUncertaintyPropagatesWithoutAnotherAttempt() {
        var http=mock(PgHttpHookExecutor.class);var continuation=mock(PgHookRunner.Continuation.class);
        var hook=(PgHookProtocol.HttpHook)PgHookProtocol.decode(new ObjectMapper(),PgHookProtocolTests.request());
        var authority=new PgHookRunner.Authority("fixture",1,(byte)1,"corp");
        var raw=PgHookProtocol.HttpResult.failed(PgHookProtocol.Outcome.UNKNOWN,1);
        var cause=new IllegalStateException("simulated effect already happened");var uncertain=new PgHookReceipt.UncertainContinuation(cause);
        when(continuation.claim(hook)).thenReturn(admittedClaim());when(http.execute(hook.payload(),authority)).thenReturn(raw);
        when(continuation.complete(hook,raw)).thenThrow(uncertain);
        assertSame(uncertain,assertThrows(PgHookReceipt.UncertainContinuation.class,()->new PgHookRunner(http).run(hook,authority,continuation)));
        assertSame(cause,uncertain.getCause());verify(continuation,times(1)).claim(hook);verify(http,times(1)).execute(hook.payload(),authority);
        verify(continuation,times(1)).complete(hook,raw);verifyNoMoreInteractions(http,continuation);
    }

    @Test void successfulTwoStepChainCompletesBeforeTheNextClaim() {
        var http=mock(PgHttpHookExecutor.class);var continuation=mock(PgHookRunner.Continuation.class);
        var first=(PgHookProtocol.HttpHook)PgHookProtocol.decode(new ObjectMapper(),PgHookProtocolTests.request());
        var next=new PgHookProtocol.HttpHook(UUID.randomUUID(),first.operationId(),first.payload());
        var authority=new PgHookRunner.Authority("fixture",1,(byte)1,"corp");var raw=PgHookProtocol.HttpResult.failed(PgHookProtocol.Outcome.UNKNOWN,1);
        var terminal=Map.<String,Object>of("ok",1,"future",true);
        when(continuation.claim(any())).thenReturn(admittedClaim());when(http.execute(any(),eq(authority))).thenReturn(raw);
        when(continuation.complete(first,raw)).thenReturn(next);when(continuation.complete(next,raw)).thenReturn(new PgHookProtocol.Terminal(terminal));
        assertSame(terminal,new PgHookRunner(http).run(first,authority,continuation));
        var order=inOrder(continuation,http);order.verify(continuation).claim(first);order.verify(http).execute(any(),eq(authority));
        order.verify(continuation).complete(first,raw);order.verify(continuation).claim(next);order.verify(http).execute(any(),eq(authority));
        order.verify(continuation).complete(next,raw);verifyNoMoreInteractions(continuation,http);
    }

    @Test void admittedClaimWithoutReceiptCapabilityStillFailsBeforeHttp() {
        var http = mock(PgHttpHookExecutor.class); var continuation = mock(PgHookRunner.Continuation.class);
        var hook = (PgHookProtocol.HttpHook) PgHookProtocol.decode(new ObjectMapper(),PgHookProtocolTests.request());
        when(continuation.claim(hook)).thenReturn(new PgHookProtocol.Terminal(Map.of("ok",1,"claimed",true)));
        assertThrows(IllegalArgumentException.class,()->new PgHookRunner(http).run(hook,new PgHookRunner.Authority("fixture",1,(byte)1,"corp"),continuation));
        verifyNoInteractions(http); verify(continuation,never()).complete(any(),any());
    }
}
