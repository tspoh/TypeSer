package p.dev;

import org.junit.jupiter.api.Test;
import java.time.Duration;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import static org.assertj.core.api.Assertions.*;

class LauncherAdmissionTests {
    @Test void waitsForAdmittedWorkWithoutCancellingItAndRefusesLaterAdmission() throws Exception {
        var gate = new LauncherAdmission();
        var admitted = new CountDownLatch(1);
        var release = new CountDownLatch(1);
        var completed = new CountDownLatch(1);
        var worker = Thread.ofPlatform().start(() -> {
            try (var work = gate.enter()) {
                admitted.countDown();
                assertThat(release.await(5, TimeUnit.SECONDS)).isTrue();
                assertThat(Thread.currentThread().isInterrupted()).isFalse();
            } catch (InterruptedException error) { throw new AssertionError(error); }
            completed.countDown();
        });
        assertThat(admitted.await(5, TimeUnit.SECONDS)).isTrue();
        assertThat(gate.closeAndAwait(Duration.ofMillis(20))).isFalse();
        assertThat(worker.isAlive()).isTrue();
        assertThatThrownBy(gate::enter).isInstanceOf(LauncherAdmission.Closed.class);
        release.countDown();
        assertThat(gate.closeAndAwait(Duration.ofSeconds(5))).isTrue();
        assertThat(completed.await(5, TimeUnit.SECONDS)).isTrue();
        worker.join();
    }

    @Test void leaseReleaseIsIdempotentAndDoesNotReleaseAnotherOperation() throws Exception {
        var gate = new LauncherAdmission();
        var first = gate.enter(); var second = gate.enter();
        first.close(); first.close();
        assertThat(gate.closeAndAwait(Duration.ZERO)).isFalse();
        second.close();
        assertThat(gate.closeAndAwait(Duration.ZERO)).isTrue();
    }

    @Test void anInterruptedWaitDoesNotReopenAdmissionOrCompleteWork() throws Exception {
        var gate = new LauncherAdmission();
        var work = gate.enter();
        var waiting = new CountDownLatch(1); var interrupted = new CountDownLatch(1);
        var stopper = Thread.ofPlatform().start(() -> {
            waiting.countDown();
            try { gate.closeAndAwait(Duration.ofSeconds(20)); }
            catch (InterruptedException expected) { interrupted.countDown(); }
        });
        assertThat(waiting.await(5, TimeUnit.SECONDS)).isTrue(); stopper.interrupt();
        assertThat(interrupted.await(5, TimeUnit.SECONDS)).isTrue(); stopper.join();
        assertThat(gate.accepting()).isFalse();
        assertThat(gate.closeAndAwait(Duration.ZERO)).isFalse();
        work.close(); assertThat(gate.closeAndAwait(Duration.ZERO)).isTrue();
    }
}
