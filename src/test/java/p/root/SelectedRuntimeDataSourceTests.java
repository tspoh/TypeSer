package p.root;

import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import com.zaxxer.hikari.HikariDataSource;
import javax.sql.DataSource;
import java.nio.file.*;
import java.sql.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

class SelectedRuntimeDataSourceTests {
    @TempDir Path temporary;
    private String previousRoot;
    @BeforeEach void remember(){previousRoot=System.getProperty("typeser.project-root");}
    @AfterEach void restore(){if(previousRoot==null)System.clearProperty("typeser.project-root");else System.setProperty("typeser.project-root",previousRoot);}
    static final class Barrier {
        final CountDownLatch entered=new CountDownLatch(1),release=new CountDownLatch(1);
        void block(){entered.countDown();try{if(!release.await(5,TimeUnit.SECONDS))throw new AssertionError("fixture barrier expired");}catch(InterruptedException error){Thread.currentThread().interrupt();throw new AssertionError(error);}}
        void await()throws Exception{assertThat(entered.await(5,TimeUnit.SECONDS)).isTrue();}
    }
    static final class Physical {
        final Connection connection=mock(Connection.class);
        final Statement facts=mock(Statement.class);
        final PreparedStatement identity=mock(PreparedStatement.class);
        final ResultSet factsRows=mock(ResultSet.class),identityRows=mock(ResultSet.class);
        final AtomicInteger closed=new AtomicInteger();
        Runnable onFacts=()->{},onIdentity=()->{};
        boolean closeFailure,autoCommit=true,recovery,readOnly;
        int version=180000;
        String database="typeser_dev",oid="42",system="123456789";
        Physical()throws Exception{
            when(connection.getAutoCommit()).thenAnswer(call->autoCommit);when(connection.createStatement()).thenReturn(facts);
            when(facts.executeQuery(anyString())).thenAnswer(call->{assertThat(call.getArgument(0,String.class)).startsWith("SELECT pg_catalog.current_setting");onFacts.run();return factsRows;});
            when(factsRows.next()).thenReturn(true);when(factsRows.getInt(1)).thenAnswer(call->version);when(factsRows.getBoolean(2)).thenAnswer(call->recovery);when(factsRows.getBoolean(3)).thenAnswer(call->readOnly);
            when(connection.prepareStatement(anyString())).thenAnswer(call->{assertThat(call.getArgument(0,String.class)).contains("pg_control_system");return identity;});
            when(identity.executeQuery()).thenAnswer(call->{onIdentity.run();return identityRows;});
            var index=new AtomicInteger();when(identityRows.next()).thenAnswer(call->index.getAndIncrement()==0);
            when(identityRows.getString(1)).thenAnswer(call->database);when(identityRows.getString(2)).thenAnswer(call->oid);when(identityRows.getString(3)).thenAnswer(call->system);
            doAnswer(call->{closed.incrementAndGet();if(closeFailure)throw new SQLException("SYNTHETIC-PRIVATE close");return null;}).when(connection).close();
        }
        void resourcesClosed()throws Exception{verify(facts).close();verify(factsRows).close();verify(identity).close();verify(identityRows).close();verify(facts).setQueryTimeout(5);verify(identity).setQueryTimeout(5);verify(identity).setMaxRows(2);}
    }
    static final class Pool implements SelectedRuntimeDataSource.Pool {
        DataSource physical;boolean realBoundary=true,configurationFailure,shutdownFailure;
        Runnable configure=()->{},borrow=()->{},shutdown=()->{};
        final AtomicInteger configured=new AtomicInteger(),borrows=new AtomicInteger(),closes=new AtomicInteger();
        final Connection logical=mock(Connection.class);
        public void configure(DataSource physical){this.physical=physical;configured.incrementAndGet();configure.run();if(configurationFailure)throw new IllegalStateException("SYNTHETIC-PRIVATE configuration");}
        public Connection borrow()throws SQLException{borrows.incrementAndGet();borrow.run();return realBoundary?physical.getConnection():logical;}
        public SelectedRuntimeDataSource.CloseOutcome shutdown(){closes.incrementAndGet();shutdown.run();return shutdownFailure?SelectedRuntimeDataSource.CloseOutcome.CLOSE_UNCONFIRMED:SelectedRuntimeDataSource.CloseOutcome.CLOSED;}
    }
    static final class Fixture {
        final SelectedStartupTests.Fixture base;
        final Physical raw=new Physical();
        final Pool pool=new Pool();
        final AtomicBoolean current=new AtomicBoolean(true),immutable=new AtomicBoolean(true);
        final AtomicInteger opens=new AtomicInteger(),factories=new AtomicInteger();
        Runnable open=()->{},create=()->{};
        org.postgresql.ds.PGSimpleDataSource supplied;
        final SelectedRuntimeDataSource source;
        Fixture(Path temp)throws Exception{
            base=new SelectedStartupTests.Fixture(temp,"empty_template");
            var transport=ExistingDatabasePreflight.capture(base.base.scope,base.settings);
            source=new SelectedRuntimeDataSource(transport,base.identity.target(),()->{if(!current.get())throw new IllegalStateException("synthetic current drift");},()->{if(!immutable.get())throw new IllegalStateException("synthetic executable drift");},
                ()->{factories.incrementAndGet();create.run();return pool;},configured->{opens.incrementAndGet();supplied=configured;open.run();return raw.connection;});
        }
    }

    @Test void capturedPhysicalConnectionChecksRealIdentityOwnersAndSeparateRuntimePolicy()throws Exception{
        var f=new Fixture(temporary);
        try(var connection=f.source.getConnection()){
            assertThat(connection).isSameAs(f.raw.connection);assertThat(f.opens).hasValue(1);assertThat(f.factories).hasValue(1);
            assertThat(f.supplied.getServerNames()).containsExactly("127.0.0.1");assertThat(f.supplied.getDatabaseName()).isEqualTo("typeser_dev");assertThat(f.supplied.getUser()).isEqualTo("fixture-user");assertThat(f.supplied.getPassword()).isEqualTo("SYNTHETIC-PRIVATE-password");
            assertThat(f.supplied.getSocketTimeout()).isZero();assertThat(f.supplied.getQueryTimeout()).isZero();assertThat(f.supplied.getConnectTimeout()).isEqualTo(10);assertThat(f.supplied.getLoginTimeout()).isEqualTo(30);
            assertThat(f.supplied.getPreparedStatementCacheQueries()).isEqualTo(256);assertThat(f.supplied.getPreparedStatementCacheSizeMiB()).isEqualTo(5);assertThat(f.supplied.getPrepareThreshold()).isEqualTo(5);
            assertThat(f.supplied.getGssEncMode()).isEqualTo("disable");assertThat(f.supplied.getSslMode()).isEqualTo("prefer");assertThat(f.supplied.getSslCert()).isEmpty();assertThat(f.supplied.getJaasLogin()).isFalse();
            f.raw.resourcesClosed();verify(f.raw.connection,never()).setAutoCommit(anyBoolean());verify(f.raw.connection,never()).setTransactionIsolation(anyInt());verify(f.raw.connection,never()).commit();verify(f.raw.connection,never()).rollback();
        }finally{f.source.close();}
        assertThat(f.pool.closes).hasValue(1);assertThat(f.source.closeOutcome()).isEqualTo(SelectedRuntimeDataSource.CloseOutcome.CLOSED);
    }

    @Test void capturedDiagnosticOverloadKeepsDiagnosticPolicyAndRedactsDriverFailure()throws Exception{
        var f=new Fixture(temporary);var transport=ExistingDatabasePreflight.capture(f.base.base.scope,f.base.settings);
        var result=ExistingDatabasePreflight.observeCompatibleContext(f.base.base.scope,transport,source->{
            assertThat(source.getServerNames()).containsExactly("127.0.0.1");assertThat(source.getUser()).isEqualTo("fixture-user");assertThat(source.getPassword()).isEqualTo("SYNTHETIC-PRIVATE-password");
            assertThat(source.getSocketTimeout()).isEqualTo(10);assertThat(source.getQueryTimeout()).isEqualTo(5);assertThat(source.getLoginTimeout()).isEqualTo(10);assertThat(source.getPreparedStatementCacheQueries()).isZero();
            throw new SQLException("SYNTHETIC-PRIVATE jdbc:postgresql://secret", "08006");
        });
        assertThat(result.status().code()).isEqualTo("database_connection_failed");assertThat(result.toString()).doesNotContain("SYNTHETIC-PRIVATE");
        Files.writeString(f.base.root.resolve("secrets/dev-secrets.json"),"invalid synthetic settings");
        var calls=new AtomicInteger();assertThat(ExistingDatabasePreflight.observeCompatibleContext(f.base.base.scope,transport,source->{calls.incrementAndGet();throw new AssertionError();}).status().ok()).isFalse();assertThat(calls).hasValue(0);
        assertThat(transport.toString()).doesNotContain("SYNTHETIC-PRIVATE");f.source.close();
    }

    @ParameterizedTest @ValueSource(strings={"oid","system","name","autoCommit","version","recovery","readonly","identityMissing"})
    void physicalTargetRefusalClosesOwnedHandleLatchesAndNeverChangesTransaction(String mismatch)throws Exception{
        var f=new Fixture(temporary);
        switch(mismatch){case "oid"->f.raw.oid="43";case "system"->f.raw.system="other";case "name"->f.raw.database="other";case "autoCommit"->f.raw.autoCommit=false;case "version"->f.raw.version=170000;case "recovery"->f.raw.recovery=true;case "readonly"->f.raw.readOnly=true;case "identityMissing"->when(f.raw.identityRows.next()).thenReturn(false);}
        assertThatThrownBy(f.source::getConnection).isInstanceOf(SQLException.class).hasNoCause();assertThat(f.raw.closed).hasValue(1);
        assertThatThrownBy(f.source::getConnection).isInstanceOf(SQLException.class);assertThat(f.opens).hasValue(1);
        verify(f.raw.connection,never()).setAutoCommit(anyBoolean());verify(f.raw.connection,never()).rollback();verify(f.raw.connection,never()).commit();f.source.close();
    }

    @ParameterizedTest @ValueSource(strings={"open","facts","identity","immutable","borrow"})
    void postWaitGuardClosesDriftedHandleBeforeHandoff(String boundary)throws Exception{
        var f=new Fixture(temporary);
        switch(boundary){case "open"->f.open=()->f.current.set(false);case "facts"->f.raw.onFacts=()->f.current.set(false);case "identity"->f.raw.onIdentity=()->f.current.set(false);case "immutable"->f.raw.onIdentity=()->f.immutable.set(false);case "borrow"->{f.pool.realBoundary=false;f.pool.borrow=()->f.current.set(false);}}
        assertThatThrownBy(f.source::getConnection).isInstanceOf(SQLException.class);
        if(boundary.equals("borrow")){verify(f.pool.logical).close();assertThat(f.opens).hasValue(0);}else assertThat(f.raw.closed).hasValue(1);
        f.current.set(true);f.immutable.set(true);assertThatThrownBy(f.source::getConnection).isInstanceOf(SQLException.class);f.source.close();
    }

    @Test void cleanupFailureTakesPriorityAndDoesNotLeakDriverException()throws Exception{
        var f=new Fixture(temporary);f.raw.closeFailure=true;f.raw.oid="43";
        var failure=catchThrowable(f.source::getConnection);assertThat(failure).isInstanceOf(SQLException.class).hasMessage("cleanup_unconfirmed").hasNoCause();assertThat(failure.toString()).doesNotContain("SYNTHETIC-PRIVATE");
        assertThatThrownBy(f.source::getConnection).isInstanceOf(SQLException.class);assertThat(f.opens).hasValue(1);f.source.close();
    }

    @ParameterizedTest @ValueSource(strings={"create","configure","configureFailure","firstBorrow","physicalOpen","identity","borrow"})
    void closingWinsAgainstEveryBlockedCreationAndBorrowWithoutCallbackDeadlock(String boundary)throws Exception{
        var f=new Fixture(temporary);var gate=new Barrier();var lateUsable=new AtomicBoolean();
        switch(boundary){case "create"->f.create=gate::block;case "configure"->f.pool.configure=gate::block;case "configureFailure"->{f.pool.configure=gate::block;f.pool.configurationFailure=true;}case "firstBorrow"->{f.pool.realBoundary=false;f.pool.borrow=()->{gate.block();lateUsable.set(true);};f.pool.shutdown=()->lateUsable.set(false);}case "physicalOpen"->f.open=gate::block;case "identity"->f.raw.onIdentity=gate::block;case "borrow"->{f.pool.realBoundary=false;f.source.getConnection().close();reset(f.pool.logical);f.pool.borrow=gate::block;}}
        try(var workers=Executors.newFixedThreadPool(2)){
            var borrow=workers.submit(()->catchThrowable(f.source::getConnection));gate.await();
            workers.submit(f.source::close).get(3,TimeUnit.SECONDS);
            assertThat(f.source.closeOutcome()).isEqualTo(SelectedRuntimeDataSource.CloseOutcome.CLOSE_UNCONFIRMED);
            gate.release.countDown();assertThat(borrow.get(5,TimeUnit.SECONDS)).isInstanceOf(SQLException.class);
        }finally{gate.release.countDown();f.source.close();}
        assertThat(f.pool.closes).hasValue(1);assertThat(lateUsable).isFalse();assertThatThrownBy(f.source::getConnection).isInstanceOf(SQLException.class);
        if(boundary.equals("physicalOpen")||boundary.equals("identity"))assertThat(f.raw.closed).hasValue(1);
        if(boundary.equals("firstBorrow")||boundary.equals("borrow"))verify(f.pool.logical).close();
    }

    @Test void secondBorrowWaitingForFirstFactoryCannotPublishAfterClose()throws Exception{
        var f=new Fixture(temporary);var gate=new Barrier();f.create=gate::block;var began=new CountDownLatch(1);
        try(var workers=Executors.newFixedThreadPool(2)){
            var first=workers.submit(()->catchThrowable(f.source::getConnection));gate.await();
            var second=workers.submit(()->{began.countDown();return catchThrowable(f.source::getConnection);});assertThat(began.await(3,TimeUnit.SECONDS)).isTrue();
            f.source.close();gate.release.countDown();assertThat(first.get(5,TimeUnit.SECONDS)).isInstanceOf(SQLException.class);assertThat(second.get(5,TimeUnit.SECONDS)).isInstanceOf(SQLException.class);
        }finally{gate.release.countDown();f.source.close();}
        assertThat(f.factories).hasValue(1);assertThat(f.pool.closes).hasValue(1);assertThat(f.opens).hasValue(0);
    }

    @Test void failedConfigurationClosesPartiallyOwnedPoolAndCannotRetry()throws Exception{
        var f=new Fixture(temporary);f.pool.configurationFailure=true;
        assertThatThrownBy(f.source::getConnection).hasNoCause().hasMessage("runtime_connection_failed");assertThat(f.pool.closes).hasValue(1);assertThat(f.opens).hasValue(0);
        assertThatThrownBy(f.source::getConnection).isInstanceOf(SQLException.class);assertThat(f.factories).hasValue(1);f.source.close();assertThat(f.pool.closes).hasValue(1);
    }

    @Test void supplierFailureAfterCloseCannotPublishOrRetryPool()throws Exception{
        var f=new Fixture(temporary);var gate=new Barrier();f.create=()->{gate.block();throw new IllegalStateException("SYNTHETIC-PRIVATE supplier failure");};
        try(var workers=Executors.newSingleThreadExecutor()){
            var result=workers.submit(()->catchThrowable(f.source::getConnection));gate.await();f.source.close();gate.release.countDown();assertThat(result.get(5,TimeUnit.SECONDS)).isInstanceOf(SQLException.class).hasNoCause();
        }finally{gate.release.countDown();f.source.close();}
        assertThat(f.source.closeOutcome()).isEqualTo(SelectedRuntimeDataSource.CloseOutcome.CLOSE_UNCONFIRMED);assertThat(f.opens).hasValue(0);assertThat(f.pool.closes).hasValue(0);assertThat(f.factories).hasValue(1);assertThatThrownBy(f.source::getConnection).isInstanceOf(SQLException.class);
    }

    @Test void identityResourcesCloseEvenWhenIdentityCursorOrTimeoutSetupFails()throws Exception{
        var f=new Fixture(temporary);doThrow(new SQLException("SYNTHETIC-PRIVATE timeout setup")).when(f.raw.identity).setQueryTimeout(5);
        assertThatThrownBy(f.source::getConnection).isInstanceOf(SQLException.class).hasNoCause();verify(f.raw.identity).close();verify(f.raw.identity,never()).executeQuery();assertThat(f.raw.closed).hasValue(1);f.source.close();
    }

    @ParameterizedTest @ValueSource(strings={"normal","failure","interrupt"})
    void closeIsIdempotentAndPreservesUnconfirmedOutcome(String outcome)throws Exception{
        var f=new Fixture(temporary);f.pool.realBoundary=false;f.source.getConnection().close();
        if(outcome.equals("failure"))f.pool.shutdownFailure=true;if(outcome.equals("interrupt"))f.pool.shutdown=()->Thread.currentThread().interrupt();
        try{f.source.close();f.source.close();assertThat(f.pool.closes).hasValue(1);assertThat(f.source.closeOutcome()).isEqualTo(outcome.equals("normal")?SelectedRuntimeDataSource.CloseOutcome.CLOSED:SelectedRuntimeDataSource.CloseOutcome.CLOSE_UNCONFIRMED);assertThatThrownBy(f.source::getConnection).isInstanceOf(SQLException.class);}finally{Thread.interrupted();}
    }

    @Test void actualUnstartedHikariPolicyHasNoAmbientTargetBindingOrPhysicalPool()throws Exception{
        SelectedRuntimeDataSource.rejectHikariOverrides();var physical=mock(DataSource.class);
        try(var pool=new HikariDataSource()){
            SelectedRuntimeDataSource.configurePolicy(pool,physical);
            assertThat(pool.getDataSource()).isSameAs(physical);assertThat(pool.getJdbcUrl()).isNull();assertThat(pool.getDataSourceJNDI()).isNull();assertThat(pool.getDataSourceClassName()).isNull();assertThat(pool.getDataSourceProperties()).isEmpty();assertThat(pool.getUsername()).isNull();assertThat(pool.getPassword()).isNull();
            assertThat(pool.getMaximumPoolSize()).isEqualTo(10);assertThat(pool.getMinimumIdle()).isEqualTo(10);assertThat(pool.getConnectionTimeout()).isEqualTo(30000);assertThat(pool.getValidationTimeout()).isEqualTo(5000);assertThat(pool.getIdleTimeout()).isEqualTo(600000);assertThat(pool.getMaxLifetime()).isEqualTo(1800000);assertThat(pool.getKeepaliveTime()).isEqualTo(120000);assertThat(pool.getInitializationFailTimeout()).isEqualTo(1);
            assertThat(pool.isAutoCommit()).isTrue();assertThat(pool.isReadOnly()).isFalse();assertThat(pool.isRegisterMbeans()).isFalse();assertThat(pool.isAllowPoolSuspension()).isFalse();assertThat(pool.getConnectionInitSql()).isEqualTo(ApplicationRegistry.MESSAGE_LOCALE_SQL);assertThat(pool.getConnectionTestQuery()).isNull();assertThat(pool.getHikariPoolMXBean()).isNull();verifyNoInteractions(physical);
        }
    }

    @Test void facadeNeverExposesDelegateOrAlternateCredentialsOrConfiguration()throws Exception{
        var f=new Fixture(temporary);assertThat(f.source.isWrapperFor(HikariDataSource.class)).isFalse();assertThatThrownBy(()->f.source.unwrap(HikariDataSource.class)).isInstanceOf(SQLFeatureNotSupportedException.class);assertThatThrownBy(()->f.source.getConnection("other","SYNTHETIC-PRIVATE")).isInstanceOf(SQLFeatureNotSupportedException.class);assertThatThrownBy(()->f.source.setLoginTimeout(1)).isInstanceOf(SQLFeatureNotSupportedException.class);assertThatThrownBy(()->f.source.setLogWriter(null)).isInstanceOf(SQLFeatureNotSupportedException.class);assertThat(f.factories).hasValue(0);assertThat(f.opens).hasValue(0);f.source.close();
    }
}
