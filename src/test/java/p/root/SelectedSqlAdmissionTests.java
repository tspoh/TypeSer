package p.root;

import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.context.support.GenericApplicationContext;
import org.springframework.context.annotation.AnnotatedBeanDefinitionReader;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.ConnectionCallback;
import org.springframework.test.util.ReflectionTestUtils;
import java.nio.file.*;
import java.nio.channels.*;
import java.sql.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
import java.util.concurrent.locks.ReentrantLock;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

/** Real startup/snapshot/service/installer owners. Files and JDBC are independent synthetic fixtures. */
class SelectedSqlAdmissionTests {
    @TempDir Path temporary;
    private String previous;
    @BeforeEach void remember(){previous=System.getProperty("typeser.project-root");}
    @AfterEach void restore(){if(previous==null)System.clearProperty("typeser.project-root");else System.setProperty("typeser.project-root",previous);}
    final class Fixture implements AutoCloseable {
        final SelectedStartupTests.Fixture values;
        final Path root,sql;
        final SelectedStartup startup;
        final GenericApplicationContext context;
        final PgPublicationSnapshots store;
        final PgPublicationSnapshots.SourceAdmission admission;
        final SelectedRuntimeDataSource source;
        final EntityRootEntryPoint point;
        final Map<String,Object> payload=Map.of("schema_name","empty_template","configuration_saved",List.of());
        Fixture()throws Exception{this("\uFEFFSELECT 'synthetic';\r\n",false);}
        Fixture(String script,boolean two)throws Exception{
            this(script,two,"empty_template");
        }
        Fixture(String script,boolean two,String selection)throws Exception{
            values=new SelectedStartupTests.Fixture(temporary,selection);root=values.root;sql=root.resolve("src/sql/runtime/0100-fixture.sql");
            Files.createDirectories(sql.getParent());Files.writeString(sql,script);
            var inputs=new LinkedHashMap<>(values.inputs);inputs.put("src/sql/runtime/0100-fixture.sql",SelectedStartupTests.hash(Files.readAllBytes(sql)));
            if(two){Files.writeString(sql.resolveSibling("0200-next.sql"),"SELECT 'next';\n");inputs.put("src/sql/runtime/0200-next.sql",SelectedStartupTests.hash(Files.readAllBytes(sql.resolveSibling("0200-next.sql")))) ;}
            for(var name:PgSnapshotText.generatorSources()){
                var file=root.resolve(name);Files.createDirectories(file.getParent());Files.writeString(file,"synthetic generator "+name);inputs.put(name,SelectedStartupTests.hash(Files.readAllBytes(file)));
            }
            var input=new SelectedStartup.Input(values.base.scope,values.identity,values.artifact,values.input.artifactSha256(),inputs);
            startup=new SelectedStartup(input,(scope,transport,connector)->values.probe.observe(scope,transport,connector),()->{values.factories.incrementAndGet();return values.pool;},s->{throw new AssertionError("No physical database");});
            context=values.initialized(startup);new AnnotatedBeanDefinitionReader(context).register(PgPublicationSnapshots.class);context.refresh();
            store=context.getBean(PgPublicationSnapshots.class);admission=context.getBean(PgPublicationSnapshots.SourceAdmission.class);source=context.getBean(SelectedRuntimeDataSource.class);point=values.base.row(15200);
        }
        void addSql()throws Exception{Files.writeString(sql.resolveSibling("0200-added.sql"),"SELECT 'changed';");}
        Path pending(){return root.resolve(".local/build/15201-pg/pending.json");}
        @Override public void close(){context.close();}
    }

    @Test void realSpringGuardOwnerAndExactBomCrLfScriptRemainBoundWithoutPool()throws Exception{
        try(var f=new Fixture()){
            f.store.requireOwner(f.source);assertThat(f.context.getBeansOfType(PgPublicationSnapshots.SourceAdmission.class)).hasSize(1);
            try(var prepared=f.store.prepare(f.point,"typeser_dev",f.payload)){assertThat(prepared.scripts()).containsExactly(new PgRuntimeInstaller.SqlScript("0100-fixture.sql","\uFEFFSELECT 'synthetic';\r\n"));}
            assertThat(f.pending()).doesNotExist();assertThat(f.values.factories).hasValue(0);assertThat(f.values.opens).hasValue(0);
        }
    }

    private void diagnosticAwaitQueue(ReentrantLock lock,AtomicReference<Thread> thread)throws Exception{
        long deadline=System.nanoTime()+TimeUnit.SECONDS.toNanos(5);
        while((thread.get()==null||!lock.hasQueuedThread(thread.get()))&&System.nanoTime()<deadline)
            java.util.concurrent.locks.LockSupport.parkNanos(1000000);
        assertThat(thread.get()).isNotNull();assertThat(lock.hasQueuedThread(thread.get())).isTrue();
    }

    @Test void diagnosticPreparedGuardQueuesOtherSchemaUntilReleaseWithoutJdbc()throws Exception{
        try(var f=new Fixture("SELECT 'diagnostic';",false,"both")){
            var worker=Executors.newSingleThreadExecutor();var thread=new AtomicReference<Thread>();var readers=new AtomicInteger();
            var lock=(ReentrantLock)ReflectionTestUtils.getField(f.store,"processLock");
            var publisher=f.values.base.row(15300);
            var prepared=f.store.prepare(publisher,"typeser_dev",Map.of("schema_name","demo_typeser","configuration_saved",List.of()));
            try{
                assertThat(publisher.getSchema().getId()).isEqualTo("demo_typeser");assertThat(f.point.getSchema().getId()).isEqualTo("empty_template");
                assertThat(lock.isHeldByCurrentThread()).isTrue();
                var guard=ReflectionTestUtils.getField(prepared,"guard");
                assertThat(((FileLock)ReflectionTestUtils.getField(guard,"lock")).isValid()).isTrue();
                var result=worker.submit(()->{thread.set(Thread.currentThread());return f.store.inspect(null,f.point,null,match->{readers.incrementAndGet();return match;});});
                diagnosticAwaitQueue(lock,thread);
                assertThatThrownBy(()->result.get(75,TimeUnit.MILLISECONDS)).isInstanceOf(TimeoutException.class);
                assertThat(result.isDone()).isFalse();assertThat(readers).hasValue(0);
                prepared.close();prepared=null;
                assertThat(result.get(5,TimeUnit.SECONDS)).isFalse();assertThat(readers).hasValue(1);
                assertThat(f.values.factories).hasValue(0);assertThat(f.values.opens).hasValue(0);
                System.out.println("B005_QUEUE_DIAGNOSTIC {\"case\":\"prepared_guard_cross_schema\",\"realProcessAndFileGuard\":true,\"queued\":true,\"fixtureCallerBudgetMs\":75,\"productRootBudgetUnchangedMs\":10000,\"readerBeforeRelease\":0,\"readerAfterRelease\":1,\"acceptedWorkContinuedAfterCallerTimeout\":true,\"jdbcTransportOpened\":false}");
            }finally{
                try{if(prepared!=null)prepared.close();}
                finally{worker.shutdown();assertThat(worker.awaitTermination(5,TimeUnit.SECONDS)).isTrue();}
            }
        }
    }

    @Test void diagnosticReadOnlyInspectionsSerializeAcrossSchemasWithoutJdbc()throws Exception{
        try(var f=new Fixture("SELECT 'diagnostic';",false,"both")){
            f.store.status();
            var workers=Executors.newFixedThreadPool(2);var entered=new CountDownLatch(1);var release=new CountDownLatch(1);
            var secondThread=new AtomicReference<Thread>();var secondReads=new AtomicInteger();
            var lock=(ReentrantLock)ReflectionTestUtils.getField(f.store,"processLock");
            try{
                var first=workers.submit(()->f.store.inspect(null,f.point,null,match->{entered.countDown();assertThat(release.await(5,TimeUnit.SECONDS)).isTrue();return match;}));
                assertThat(entered.await(5,TimeUnit.SECONDS)).isTrue();
                var second=workers.submit(()->{secondThread.set(Thread.currentThread());return f.store.inspect(null,f.values.base.row(15300),null,match->{secondReads.incrementAndGet();return match;});});
                diagnosticAwaitQueue(lock,secondThread);
                assertThatThrownBy(()->second.get(75,TimeUnit.MILLISECONDS)).isInstanceOf(TimeoutException.class);
                assertThat(second.isDone()).isFalse();assertThat(secondReads).hasValue(0);
                release.countDown();assertThat(first.get(5,TimeUnit.SECONDS)).isFalse();assertThat(second.get(5,TimeUnit.SECONDS)).isFalse();
                assertThat(secondReads).hasValue(1);assertThat(lock.isLocked()).isFalse();
                assertThat(f.values.factories).hasValue(0);assertThat(f.values.opens).hasValue(0);
                System.out.println("B005_QUEUE_DIAGNOSTIC {\"case\":\"readers_cross_schema\",\"actualInspectOwners\":true,\"queued\":true,\"fixtureCallerBudgetMs\":75,\"productRootBudgetUnchangedMs\":10000,\"secondReaderBeforeRelease\":0,\"secondReaderAfterRelease\":1,\"jdbcTransportOpened\":false}");
            }finally{release.countDown();workers.shutdown();assertThat(workers.awaitTermination(5,TimeUnit.SECONDS)).isTrue();}
        }
    }

    @Test void diagnosticFileLockWaitUsesExistingAdapterAndDefersReader()throws Exception{
        try(var f=new Fixture()){
            f.store.status();
            var worker=Executors.newSingleThreadExecutor();var entered=new CountDownLatch(1);var release=new CountDownLatch(1);
            var channel=mock(FileChannel.class);var held=mock(FileLock.class);var readers=new AtomicInteger();
            when(channel.lock()).thenAnswer(call->{entered.countDown();assertThat(release.await(5,TimeUnit.SECONDS)).isTrue();return held;});
            try{
                var result=worker.submit(()->{try(var channels=mockStatic(FileChannel.class,call->channel)){
                    return f.store.inspect(null,f.point,null,match->{readers.incrementAndGet();return match;});
                }});
                assertThat(entered.await(5,TimeUnit.SECONDS)).isTrue();
                assertThatThrownBy(()->result.get(75,TimeUnit.MILLISECONDS)).isInstanceOf(TimeoutException.class);
                assertThat(result.isDone()).isFalse();assertThat(readers).hasValue(0);
                release.countDown();assertThat(result.get(5,TimeUnit.SECONDS)).isFalse();assertThat(readers).hasValue(1);
                verify(held).close();verify(channel).close();
                assertThat(((ReentrantLock)ReflectionTestUtils.getField(f.store,"processLock")).isLocked()).isFalse();
                assertThat(f.values.factories).hasValue(0);assertThat(f.values.opens).hasValue(0);
                System.out.println("B005_QUEUE_DIAGNOSTIC {\"case\":\"file_lock_adapter\",\"actualInspectOwner\":true,\"nativeFileLockNotClaimed\":true,\"fixtureCallerBudgetMs\":75,\"productRootBudgetUnchangedMs\":10000,\"readerBeforeRelease\":0,\"readerAfterRelease\":1,\"resourcesClosed\":true,\"jdbcTransportOpened\":false}");
            }finally{release.countDown();worker.shutdown();assertThat(worker.awaitTermination(5,TimeUnit.SECONDS)).isTrue();}
        }
    }

    @ParameterizedTest @ValueSource(strings={"add","remove","change"})
    void immutableSqlDriftRefusesBeforeOwningFilesystemMutation(String change)throws Exception{
        try(var f=new Fixture()){
            if(change.equals("add"))f.addSql();else if(change.equals("remove"))Files.delete(f.sql);else Files.writeString(f.sql,"changed bytes");
            assertThatThrownBy(()->f.store.prepare(f.point,"typeser_dev",f.payload)).hasMessage("startup_source_inputs_changed");
            assertThat(f.root.resolve(".local/runtime")).doesNotExist();assertThat(f.root.resolve(".local/build")).doesNotExist();
            assertThatThrownBy(f.store::status).hasMessage("startup_source_inputs_changed");
        }
    }

    @ParameterizedTest @ValueSource(strings={".git","secrets",".local","node_modules"})
    void restrictedEntriesAreRejectedBeforeAnyChildMetadataOrInstallerInspection(String name)throws Exception{
        try(var f=new Fixture()){
            var directory=f.sql.getParent();var denied=directory.resolve(name);var entries=List.of(f.sql,denied);var inspections=new AtomicInteger();
            try(var files=mockStatic(Files.class,call->{
                if(call.getArguments().length>0&&denied.equals(call.getArgument(0))){inspections.incrementAndGet();throw new AssertionError("restricted child inspected");}
                if(call.getMethod().getName().equals("newDirectoryStream")&&directory.equals(call.getArgument(0)))return new DirectoryStream<Path>(){public Iterator<Path> iterator(){return entries.iterator();}public void close(){}};
                return call.callRealMethod();
            })){assertThatThrownBy(f.store::status).hasMessage("startup_source_inputs_changed");}
            assertThat(inspections).hasValue(0);assertThat(f.root.resolve(".local/runtime")).doesNotExist();
        }
    }

    @Test void linkedImmediateChildIsRefusedBeforeUnchangedInstallerCanStatIt()throws Exception{
        try(var f=new Fixture()){
            var linked=f.sql.resolveSibling("0200-link.sql");Files.writeString(linked,"synthetic link target");var ownerStats=new AtomicInteger();
            try(var files=mockStatic(Files.class,call->{if(call.getMethod().getName().equals("isSymbolicLink")&&linked.equals(call.getArgument(0)))return true;if(call.getMethod().getName().equals("isRegularFile")&&linked.equals(call.getArgument(0))){ownerStats.incrementAndGet();throw new AssertionError("installer inspected linked child");}return call.callRealMethod();})){
                assertThatThrownBy(f.store::status).hasMessage("startup_source_inputs_changed");
            }assertThat(ownerStats).hasValue(0);
        }
    }

    @ParameterizedTest @ValueSource(strings={"normalised","changedReturn","changedDisk"})
    void actualReadScriptsOutputAndPostReadInventoryAreBothChecked(String mode)throws Exception{
        try(var f=new Fixture()){
            var read=new AtomicBoolean();
            try(var files=mockStatic(Files.class,call->{var result=call.callRealMethod();if(call.getMethod().getName().equals("readString")&&f.sql.equals(call.getArgument(0))&&read.compareAndSet(false,true)){
                    if(mode.equals("changedDisk")){Files.writeString(f.sql,"changed after owner read");return result;}
                    return mode.equals("normalised")?result.toString().replace("\r\n","\n"):result+" ";
                }return result;})){
                assertThatThrownBy(()->f.store.prepare(f.point,"typeser_dev",f.payload)).hasMessage("startup_source_inputs_changed");
            }assertThat(read).isTrue();assertThat(f.root.resolve(".local/build")).doesNotExist();
        }
    }

    @ParameterizedTest @ValueSource(strings={"order","duplicate","missing","extra","malformed"})
    void typedLoadedListRequiresExactOrderedStrictUtf8Projection(String kind)throws Exception{
        try(var f=new Fixture("SELECT 'first';\r\n",true)){
            var scripts=new ArrayList<>(PgRuntimeInstaller.readScripts(f.root));
            switch(kind){case "order"->Collections.reverse(scripts);case "duplicate"->scripts.add(scripts.getFirst());case "missing"->scripts.removeLast();case "extra"->scripts.add(new PgRuntimeInstaller.SqlScript("0300-other.sql","SELECT 3;"));case "malformed"->scripts.set(0,new PgRuntimeInstaller.SqlScript("0100-fixture.sql","\uD800"));}
            assertThatThrownBy(()->f.admission.loaded(scripts)).hasMessage("startup_source_inputs_changed");assertThatThrownBy(f.startup::checkCurrent).hasMessage("startup_source_inputs_changed");
        }
    }

    @Test void preparedListRechecksAfterPublicationWaitButCleanupStillReleasesEvidence()throws Exception{
        try(var f=new Fixture()){
            var prepared=f.store.prepare(f.point,"typeser_dev",f.payload);assertThat(f.pending()).isRegularFile();f.addSql();
            assertThatThrownBy(prepared::scripts).hasMessage("startup_source_inputs_changed");prepared.rolledBack();prepared.close();assertThat(f.pending()).doesNotExist();
            var lock=(ReentrantLock)ReflectionTestUtils.getField(f.store,"processLock");assertThat(lock.isLocked()).isFalse();
        }
    }

    @Test void processLockWaitDriftCannotCreateRuntimeDirectory()throws Exception{
        try(var f=new Fixture();var worker=Executors.newSingleThreadExecutor()){
            var lock=(ReentrantLock)ReflectionTestUtils.getField(f.store,"processLock");var thread=new AtomicReference<Thread>();lock.lock();
            try{var result=worker.submit(()->{thread.set(Thread.currentThread());return catchThrowable(f.store::status);});
                long deadline=System.nanoTime()+TimeUnit.SECONDS.toNanos(5);while((thread.get()==null||!lock.hasQueuedThread(thread.get()))&&System.nanoTime()<deadline)java.util.concurrent.locks.LockSupport.parkNanos(1000000);
                assertThat(thread.get()).isNotNull();assertThat(lock.hasQueuedThread(thread.get())).isTrue();f.addSql();lock.unlock();
                assertThat(result.get(5,TimeUnit.SECONDS)).hasMessage("startup_source_inputs_changed");assertThat(f.root.resolve(".local/runtime")).doesNotExist();
            }finally{if(lock.isHeldByCurrentThread())lock.unlock();}
        }
    }

    @ParameterizedTest @ValueSource(strings={"status","prepare","inspect"})
    void channelLockWaitDriftClosesBothResourcesAndDoesNotReachReader(String operation)throws Exception{
        try(var f=new Fixture();var worker=Executors.newSingleThreadExecutor()){
            if(operation.equals("inspect"))f.store.status();
            var entered=new CountDownLatch(1);var release=new CountDownLatch(1);var channel=mock(FileChannel.class);var held=mock(FileLock.class);var reads=new AtomicInteger();
            when(channel.lock()).thenAnswer(call->{entered.countDown();assertThat(release.await(5,TimeUnit.SECONDS)).isTrue();return held;});
            try{var result=worker.submit(()->{try(var channels=mockStatic(FileChannel.class,call->channel)){
                    return catchThrowable(()->{switch(operation){case "status"->f.store.status();case "prepare"->f.store.prepare(f.point,"typeser_dev",f.payload);case "inspect"->f.store.inspect(null,f.point,null,match->{reads.incrementAndGet();return match;});}});
                }});assertThat(entered.await(5,TimeUnit.SECONDS)).isTrue();f.addSql();release.countDown();assertThat(result.get(5,TimeUnit.SECONDS)).hasMessage("startup_source_inputs_changed");
            }finally{release.countDown();}
            verify(held).close();verify(channel).close();assertThat(reads).hasValue(0);assertThat(((ReentrantLock)ReflectionTestUtils.getField(f.store,"processLock")).isLocked()).isFalse();
        }
    }

    @Test void inspectMissingLockExitCannotReturnFalseAfterSourceChanges()throws Exception{
        try(var f=new Fixture()){
            var lock=f.root.resolve(".local/runtime/pg-snapshots.lock");var readers=new AtomicInteger();var changed=new AtomicBoolean();
            try(var files=mockStatic(Files.class,call->{if(call.getMethod().getName().equals("exists")&&lock.equals(call.getArgument(0))&&changed.compareAndSet(false,true)){f.addSql();return false;}return call.callRealMethod();})){
                assertThatThrownBy(()->f.store.inspect(null,f.point,null,match->{readers.incrementAndGet();return match;})).hasMessage("startup_source_inputs_changed");
            }assertThat(readers).hasValue(0);assertThat(f.root.resolve(".local/runtime")).doesNotExist();
        }
    }

    @Test void generatorDriftDuringCurrentIndexReadCannotInvalidatePriorSnapshots()throws Exception{
        try(var f=new Fixture()){
            try(var prepared=f.store.prepare(f.point,"typeser_dev",f.payload)){prepared.committing();prepared.committed();}
            var index=Files.readString(f.root.resolve(".local/pg-publications.json"));var generator=f.root.resolve(PgSnapshotText.generatorSources().getFirst());var changed=new AtomicBoolean();
            try(var files=mockStatic(Files.class,call->{var result=call.callRealMethod();if(call.getMethod().getName().equals("readString")&&generator.equals(call.getArgument(0))&&changed.compareAndSet(false,true))Files.writeString(generator,"late generator drift");return result;})){
                assertThatThrownBy(f.store::status).hasMessage("startup_source_inputs_changed");
            }assertThat(Files.readString(f.root.resolve(".local/pg-publications.json"))).isEqualTo(index);
            try(var saves=Files.list(f.root.resolve(".local/build/15201-pg"))){assertThat(saves.filter(Files::isDirectory).count()).isEqualTo(1);}
        }
    }

    @ParameterizedTest @ValueSource(strings={"strict","observer"})
    void configurationOnlyEditsDoNotRebaselineWitnessOrInvalidateSelectedRun(String route)throws Exception{
        try(var f=new Fixture()){
            var sources=f.store.configurationSources(f.point);PgPublicationSnapshots.CanonicalSnapshot canonical;
            try(var prepared=f.store.prepare(f.point,"typeser_dev",f.payload)){canonical=prepared.evidence();prepared.committing();prepared.committed();}
            var witness=new PublicationReadiness.Witness("fixture",new PublicationReadiness.Facts("123456789","42","empty_template","1","admin","admin",1),canonical,sources);
            if(route.equals("strict"))assertThat(f.store.<Boolean>inspect(witness,f.point,f.payload,match->match)).isTrue();
            else assertThat(f.store.<Boolean>inspectForObservation(witness,f.point,f.payload,match->match)).isEqualTo(new PgPublicationSnapshots.Inspected<>(true));
            Files.writeString(f.root.resolve("solutions.demo/empty_template/dba/form.ts"),"new caption");Files.writeString(f.root.resolve("solutions.demo/empty_template/generated-sites.ts"),"synthetic Sites");
            if(route.equals("strict"))assertThat(f.store.<Boolean>inspect(witness,f.point,f.payload,match->match)).isFalse();
            else assertThat(f.store.<Boolean>inspectForObservation(witness,f.point,f.payload,match->match)).isEqualTo(new PgPublicationSnapshots.Inspected<>(false));
            f.startup.checkCurrent();
        }
    }

    @Test void observationDefersOtherSchemaWithoutReaderWhileActualPreparedOwnsGuard()throws Exception{
        try(var f=new Fixture("SELECT 'synthetic';\n",false,"both");var workers=Executors.newFixedThreadPool(2)){
            var entered=new CountDownLatch(1);var release=new CountDownLatch(1);var readers=new AtomicInteger();
            var owner=workers.submit(()->{try(var prepared=f.store.prepare(f.values.base.row(15300),"typeser_dev",Map.of("schema_name","demo_typeser"))){entered.countDown();assertThat(release.await(5,TimeUnit.SECONDS)).isTrue();}return true;});
            try{
                assertThat(entered.await(5,TimeUnit.SECONDS)).isTrue();
                var observer=workers.submit(()->f.store.inspectForObservation(null,f.point,null,match->{readers.incrementAndGet();return match;}));
                assertThat(observer.get(5,TimeUnit.SECONDS)).isEqualTo(new PgPublicationSnapshots.InspectionBusy<>());
                assertThat(readers).hasValue(0);assertThat(owner.isDone()).isFalse();
            }finally{release.countDown();assertThat(owner.get(5,TimeUnit.SECONDS)).isTrue();}
            assertThat(f.store.inspectForObservation(null,f.point,null,match->{readers.incrementAndGet();return match;})).isEqualTo(new PgPublicationSnapshots.Inspected<>(false));
            assertThat(readers).hasValue(1);assertThat(f.values.factories).hasValue(0);assertThat(f.values.opens).hasValue(0);
        }
    }

    @Test void observationDefersRealSameJvmFileLockOverlapAndClosesOnlyItsOwnChannel()throws Exception{
        try(var f=new Fixture()){
            f.store.status();var readers=new AtomicInteger();var lock=(ReentrantLock)ReflectionTestUtils.getField(f.store,"processLock");
            try(var channel=FileChannel.open(f.root.resolve(".local/runtime/pg-snapshots.lock"),StandardOpenOption.WRITE);var held=channel.lock()){
                assertThat(f.store.inspectForObservation(null,f.point,null,match->{readers.incrementAndGet();return match;})).isEqualTo(new PgPublicationSnapshots.InspectionBusy<>());
                assertThat(held.isValid()).isTrue();assertThat(channel.isOpen()).isTrue();assertThat(lock.isLocked()).isFalse();assertThat(readers).hasValue(0);
            }
            assertThat(f.store.inspectForObservation(null,f.point,null,match->{readers.incrementAndGet();return match;})).isEqualTo(new PgPublicationSnapshots.Inspected<>(false));
            assertThat(readers).hasValue(1);assertThat(lock.isLocked()).isFalse();
        }
    }

    @ParameterizedTest @ValueSource(strings={"sql","generator","artifact"})
    void invalidSelectedInputCannotBeHiddenBehindBusyProcessLock(String kind)throws Exception{
        try(var f=new Fixture();var worker=Executors.newSingleThreadExecutor()){
            var lock=(ReentrantLock)ReflectionTestUtils.getField(f.store,"processLock");var held=new CountDownLatch(1);var release=new CountDownLatch(1);
            var owner=worker.submit(()->{lock.lock();try{held.countDown();assertThat(release.await(5,TimeUnit.SECONDS)).isTrue();}finally{lock.unlock();}return true;});
            try{
                assertThat(held.await(5,TimeUnit.SECONDS)).isTrue();
                if(kind.equals("sql"))f.addSql();else Files.writeString(f.root.resolve(kind.equals("artifact")?f.values.artifact:PgSnapshotText.generatorSources().getFirst()),"changed immutable input");
                assertThatThrownBy(()->f.store.inspectForObservation(null,f.point,null,match->{throw new AssertionError("Reader must not run");})).hasMessage("startup_source_inputs_changed");
                assertThatThrownBy(f.startup::checkCurrent).hasMessage("startup_source_inputs_changed");
            }finally{release.countDown();assertThat(owner.get(5,TimeUnit.SECONDS)).isTrue();}
        }
    }

    @ParameterizedTest @ValueSource(strings={"null","overlap","io","security","late-drift","close"})
    void observationClassifiesOnlyTheExactFileLockAcquisitionAndPropagatesCleanupOrSourceFailures(String kind)throws Exception{
        try(var f=new Fixture()){
            f.store.status();var channel=mock(FileChannel.class);var readers=new AtomicInteger();
            when(channel.tryLock()).thenAnswer(call->{
                if(kind.equals("overlap"))throw new OverlappingFileLockException();
                if(kind.equals("io"))throw new java.io.IOException("synthetic acquisition failure");
                if(kind.equals("security"))throw new SecurityException("synthetic security refusal");
                if(kind.equals("late-drift"))f.addSql();
                return null;
            });
            if(kind.equals("close"))doThrow(new java.io.IOException("synthetic close failure")).when(channel).close();
            try(var channels=mockStatic(FileChannel.class,call->channel)){
                org.assertj.core.api.ThrowableAssert.ThrowingCallable observe=()->assertThat(f.store.inspectForObservation(null,f.point,null,match->{readers.incrementAndGet();return match;})).isEqualTo(new PgPublicationSnapshots.InspectionBusy<>());
                if(kind.equals("io"))assertThatThrownBy(observe).hasMessage("synthetic acquisition failure");
                else if(kind.equals("security"))assertThatThrownBy(observe).isInstanceOf(SecurityException.class).hasMessage("synthetic security refusal");
                else if(kind.equals("late-drift"))assertThatThrownBy(observe).hasMessage("startup_source_inputs_changed");
                else if(kind.equals("close"))assertThatThrownBy(observe).hasMessage("synthetic close failure");
                else assertThatCode(observe).doesNotThrowAnyException();
            }
            verify(channel).close();verify(channel,never()).lock();assertThat(readers).hasValue(0);
            assertThat(((ReentrantLock)ReflectionTestUtils.getField(f.store,"processLock")).isLocked()).isFalse();
        }
    }

    @Test void observationMissingLockPreservesBothReaderChecksWithoutCreatingAnything()throws Exception{
        try(var f=new Fixture()){
            var reads=new AtomicInteger();
            assertThat(f.store.inspectForObservation(null,f.point,null,match->{reads.incrementAndGet();return match;})).isEqualTo(new PgPublicationSnapshots.Inspected<>(false));
            assertThatThrownBy(()->f.store.inspectForObservation(null,f.point,null,match->{reads.incrementAndGet();f.addSql();return match;})).hasMessage("startup_source_inputs_changed");
            assertThat(reads).hasValue(2);assertThat(f.root.resolve(".local/runtime")).doesNotExist();
        }
    }

    @Test void acquiredObservationPropagatesReaderFailureAndReleasesBothLocks()throws Exception{
        try(var f=new Fixture()){
            f.store.status();
            assertThatThrownBy(()->f.store.inspectForObservation(null,f.point,null,match->{throw new java.io.IOException("synthetic reader failure");})).hasMessage("synthetic reader failure");
            assertThat(((ReentrantLock)ReflectionTestUtils.getField(f.store,"processLock")).isLocked()).isFalse();
            assertThat(f.store.inspectForObservation(null,f.point,null,match->match)).isEqualTo(new PgPublicationSnapshots.Inspected<>(false));
        }
    }

    final class Service implements AutoCloseable {
        final Fixture f;
        final JdbcTemplate jdbc=mock(JdbcTemplate.class);
        final Connection connection=mock(Connection.class);
        final AtomicBoolean auto=new AtomicBoolean(true);
        final List<String> executed=new ArrayList<>();
        final CServicePgDba service;
        boolean admitted=true,commitUnknown;
        Runnable publicationLock=()->{},commit=()->{};
        Service(Fixture f,Optional<PgPublicationSnapshots> snapshots)throws Exception{
            this.f=f;when(jdbc.getDataSource()).thenReturn(f.source);when(connection.getAutoCommit()).thenAnswer(call->auto.get());when(connection.getCatalog()).thenReturn("typeser_dev");doAnswer(call->{auto.set(call.getArgument(0));return null;}).when(connection).setAutoCommit(anyBoolean());
            doAnswer(call->{commit.run();if(commitUnknown)throw new SQLException("synthetic unknown COMMIT","08006");return null;}).when(connection).commit();
            when(connection.prepareStatement(anyString())).thenAnswer(call->{String sql=call.getArgument(0);var statement=mock(PreparedStatement.class);
                when(statement.execute()).thenAnswer(c->{if(sql.contains("pg_advisory_xact_lock"))publicationLock.run();executed.add(sql);return false;});
                when(statement.executeQuery()).thenAnswer(c->{var rows=mock(ResultSet.class);when(rows.next()).thenReturn(true,false);when(rows.getString(1)).thenReturn("empty_template");var wasNull=new AtomicBoolean();when(rows.getLong(anyInt())).thenAnswer(r->{int column=r.getArgument(0);wasNull.set(column!=2);return column==2?42L:0L;});when(rows.wasNull()).thenAnswer(r->wasNull.get());return rows;});return statement;
            });
            when(connection.createStatement()).thenAnswer(call->{
                var statement=mock(Statement.class);
                when(statement.execute(anyString())).thenAnswer(c->{executed.add(c.getArgument(0));return false;});
                when(statement.executeUpdate(startsWith("UPDATE a_runtime_installation SET published_version="))).thenAnswer(c->{
                    assertThat(auto.get()).isFalse();
                    executed.add(c.getArgument(0));
                    return 1;
                });
                when(statement.executeQuery(anyString())).thenAnswer(c->{var rows=mock(ResultSet.class);when(rows.next()).thenReturn(true);return rows;});
                return statement;
            });
            when(connection.prepareCall(anyString())).thenAnswer(call->{var statement=mock(CallableStatement.class);when(statement.getObject(9)).thenAnswer(c->admitted?"{\"ok\":1}":"{\"ok\":0}");when(statement.getObject(3)).thenReturn("{\"ok\":1}");return statement;});
            doAnswer(call->((ConnectionCallback<?>)call.getArgument(0)).doInConnection(connection)).when(jdbc).execute(any(ConnectionCallback.class));
            service=new CServicePgDba(jdbc,new tools.jackson.databind.ObjectMapper(),snapshots,mock(EventJournal.class));
        }
        Map call(){return service.call(new PgRequest("conf-save",f.payload,false,null,null,"cookie","http://localhost:15201"),f.point);}
        @Override public void close(){}
    }

    @Test void failedRealDbaAdmissionDoesNotStageOrStartTransaction()throws Exception{
        try(var f=new Fixture();var call=new Service(f,Optional.of(f.store))){call.admitted=false;assertThat(call.call().get("ok")).isEqualTo(0);verify(call.connection,never()).setAutoCommit(false);assertThat(f.root.resolve(".local/build")).doesNotExist();assertThat(call.executed).noneMatch(s->s.contains("DO $routines$"));}
    }

    @ParameterizedTest @ValueSource(strings={"missing","unbound","foreign"})
    void selectedSourceRequiresActualOwnedSnapshotBeforeTransactionOrInstall(String kind)throws Exception{
        try(var f=new Fixture()){
            PgPublicationSnapshots snapshot=null;GenericApplicationContext other=null;
            if(kind.equals("unbound"))snapshot=new PgPublicationSnapshots(f.root,new org.springframework.mock.env.MockEnvironment());
            if(kind.equals("foreign")){
                var foreign=new SelectedStartup(new SelectedStartup.Input(f.values.base.scope,f.values.identity,f.values.artifact,f.values.input.artifactSha256(),new LinkedHashMap<>(f.values.inputs)),(s,t,c)->f.values.compatible(),()->f.values.pool,s->{throw new AssertionError();});
                other=f.values.initialized(foreign);other.refresh();snapshot=new PgPublicationSnapshots(f.root,f.values.base.environment,other.getBean(PgPublicationSnapshots.SourceAdmission.class));
            }
            try(var call=new Service(f,Optional.ofNullable(snapshot))){var failure=catchThrowable(call::call);assertThat(failure).isInstanceOf(IllegalStateException.class);assertThat(ConfigurationPublicationFailure.find(failure).response().get("publication_outcome")).isEqualTo("not_started");verify(call.connection,never()).setAutoCommit(false);assertThat(f.root.resolve(".local/build")).doesNotExist();}
            finally{if(other!=null)other.close();}
        }
    }

    @Test void publicationLockDriftRollsBackWithoutInstallerAndReleasesPending()throws Exception{
        try(var f=new Fixture();var call=new Service(f,Optional.of(f.store))){call.publicationLock=()->{try{f.addSql();}catch(Exception e){throw new AssertionError(e);}};
            var failure=catchThrowable(call::call);assertThat(failure).hasMessage("startup_source_inputs_changed");assertThat(ConfigurationPublicationFailure.find(failure).response().get("publication_outcome")).isEqualTo("rolled_back");verify(call.connection).rollback();verify(call.connection,never()).commit();assertThat(call.executed).noneMatch(s->s.contains("DO $routines$"));assertThat(f.pending()).doesNotExist();
        }
    }

    @ParameterizedTest @ValueSource(strings={"success","postCommitDrift","commitUnknown"})
    void actualInstallerAndServicePreserveCommitAndPendingOutcomes(String kind)throws Exception{
        try(var f=new Fixture();var call=new Service(f,Optional.of(f.store))){
            call.commitUnknown=kind.equals("commitUnknown");if(kind.equals("postCommitDrift"))call.commit=()->{try{f.addSql();}catch(Exception e){throw new AssertionError(e);}};
            if(call.commitUnknown){var failure=catchThrowable(call::call);assertThat(failure).isInstanceOf(SQLException.class);assertThat(ConfigurationPublicationFailure.find(failure).response().get("publication_outcome")).isEqualTo("commit_unknown");assertThat(f.pending()).isRegularFile();}
            else{var result=call.call();assertThat(result.get("ok")).isEqualTo(1);assertThat(result.get("publication_outcome")).isEqualTo(kind.equals("success")?"committed":"committed_snapshot_failed");verify(call.connection,never()).rollback();if(kind.equals("postCommitDrift"))assertThat(f.pending()).isRegularFile();else assertThat(f.pending()).doesNotExist();}
            assertThat(call.executed).anyMatch(s->s.startsWith("UPDATE a_runtime_installation SET published_version="));
            verify(call.connection).commit();assertThat(call.executed).anyMatch(s->s.contains("DO $routines$"));assertThat(call.executed).contains("\uFEFFSELECT 'synthetic';\r\n");
        }
    }
}
