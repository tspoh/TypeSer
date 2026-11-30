package p.root;

import com.zaxxer.hikari.HikariDataSource;
import p.App;
import javax.sql.DataSource;
import java.io.PrintWriter;
import java.sql.*;
import java.util.Objects;
import java.util.logging.Logger;

/** Context-owned pool; a close linearizes before any later pool/connection handoff. */
public final class SelectedRuntimeDataSource implements DataSource,AutoCloseable {
    public enum CloseOutcome { OPEN, CLOSING, CLOSED, CLOSE_UNCONFIRMED }
    interface Pool {
        void configure(DataSource physical) throws Exception;
        Connection borrow() throws SQLException;
        CloseOutcome shutdown();
    }
    @FunctionalInterface interface PoolFactory { Pool create() throws Exception; }
    private final Object lock=new Object();
    private final App.CurrentRunGuard cheap,executable;
    private final PoolFactory factory;
    private final DataSource physical;
    private CloseOutcome outcome=CloseOutcome.OPEN;
    private Pool pool;
    private Pool retiring;
    private boolean creating,refused,cleanupUnconfirmed;
    private int active,borrowing;

    SelectedRuntimeDataSource(ExistingDatabasePreflight.CapturedTransport transport,
            ExistingDatabasePreflight.TargetIdentity expected,App.CurrentRunGuard cheap,App.CurrentRunGuard executable){
        this(transport,expected,cheap,executable,ManagedPool::new,source->source.getConnection());
    }

    SelectedRuntimeDataSource(ExistingDatabasePreflight.CapturedTransport transport,
            ExistingDatabasePreflight.TargetIdentity expected,App.CurrentRunGuard cheap,App.CurrentRunGuard executable,
            PoolFactory factory,ExistingDatabasePreflight.Connector connector){
        this.cheap=Objects.requireNonNull(cheap);this.executable=Objects.requireNonNull(executable);this.factory=Objects.requireNonNull(factory);
        Objects.requireNonNull(transport);Objects.requireNonNull(expected);Objects.requireNonNull(connector);
        physical=new DataSource(){
            public Connection getConnection()throws SQLException{
                begin(false);Connection connection=null;
                try{
                    check(true);connection=connector.open(transport.runtimeSource());check(false);
                    if(connection==null)throw new SQLException("runtime_connection_unavailable");
                    ExistingDatabasePreflight.verifyRuntimeConnection(connection,expected,()->checkUnchecked(false));
                    check(true);
                    synchronized(lock){requireOpen();var result=connection;connection=null;return result;}
                }catch(SQLException error){throw sanitized(error);}
                catch(RuntimeException error){refuse();throw new SQLException("runtime_connection_refused");}
                finally{try{discard(connection);}finally{end(false);}}
            }
            public Connection getConnection(String user,String password)throws SQLException{throw unsupported();}
            public int getLoginTimeout(){return 30;}
            public void setLoginTimeout(int seconds)throws SQLException{if(seconds!=30)throw unsupported();}
            public PrintWriter getLogWriter(){return null;}
            public void setLogWriter(PrintWriter writer)throws SQLException{throw unsupported();}
            public Logger getParentLogger()throws SQLFeatureNotSupportedException{throw unsupported();}
            public <T>T unwrap(Class<T> type)throws SQLException{throw unsupported();}
            public boolean isWrapperFor(Class<?> type){return false;}
        };
    }

    private void begin(boolean borrow)throws SQLException{synchronized(lock){requireOpen();active++;if(borrow)borrowing++;}}
    private void end(boolean borrow){
        Pool dispose=null;
        synchronized(lock){active--;if(borrow)borrowing--;
            // A physical callback never closes its own Hikari executor. A completed facade
            // borrow has left Hikari's lazy-construction/borrow stack and can dispose it.
            if(borrow&&borrowing==0&&retiring!=null){dispose=retiring;retiring=null;}
            lock.notifyAll();
        }
        if(dispose!=null)shutdown(dispose);
    }
    private void requireOpen()throws SQLException{if(outcome!=CloseOutcome.OPEN||refused)throw new SQLException("runtime_datasource_refused");}
    /** State only: no delegate, I/O or guard callback while holding the DataSource lock. */
    void assertAdmission(){
        synchronized(lock){
            if(cleanupUnconfirmed)throw new IllegalStateException("cleanup_unconfirmed");
            if(refused||outcome!=CloseOutcome.OPEN)throw new IllegalStateException("runtime_datasource_refused");
        }
    }
    private void refuse(){synchronized(lock){refused=true;}}
    private void check(boolean full)throws SQLException{
        synchronized(lock){requireOpen();}
        try{cheap.check();if(full)executable.check();}
        catch(RuntimeException error){refuse();throw new SQLException("runtime_inputs_refused");}
        synchronized(lock){requireOpen();}
    }
    private void checkUnchecked(boolean full){try{check(full);}catch(SQLException error){throw new IllegalStateException("runtime_inputs_refused");}}
    private SQLException sanitized(SQLException error){return new SQLException("cleanup_unconfirmed".equals(error.getMessage())?"cleanup_unconfirmed":"runtime_connection_failed");}
    private void discard(Connection connection)throws SQLException{
        if(connection!=null)try{connection.close();}catch(SQLException|RuntimeException error){synchronized(lock){refused=true;cleanupUnconfirmed=true;}throw new SQLException("cleanup_unconfirmed");}
    }

    private Pool pool()throws SQLException{
        synchronized(lock){
            while(creating&&outcome==CloseOutcome.OPEN&&!refused){try{lock.wait();}catch(InterruptedException error){Thread.currentThread().interrupt();throw new SQLException("runtime_borrow_interrupted");}}
            requireOpen();if(pool!=null)return pool;creating=true;
        }
        Pool made=null;boolean published=false;
        try{
            check(true);rejectHikariOverrides();made=Objects.requireNonNull(factory.create());
            check(false);made.configure(physical);check(true);
            synchronized(lock){requireOpen();pool=made;published=true;return made;}
        }catch(Exception error){refuse();throw new SQLException("runtime_pool_initialization_failed");}
        finally{
            if(!published&&made!=null)shutdown(made);
            synchronized(lock){creating=false;lock.notifyAll();}
        }
    }

    @Override public Connection getConnection()throws SQLException{
        begin(true);Connection connection=null;
        try{
            check(false);var selected=pool();connection=selected.borrow();check(false);
            if(connection==null)throw new SQLException("runtime_connection_unavailable");
            synchronized(lock){requireOpen();var result=connection;connection=null;return result;}
        }catch(SQLException error){throw sanitized(error);}
        catch(RuntimeException error){throw new SQLException("runtime_borrow_failed");}
        finally{try{discard(connection);}finally{end(true);}}
    }

    private CloseOutcome shutdown(Pool owned){
        CloseOutcome result;
        try{result=owned.shutdown();if(result!=CloseOutcome.CLOSED)result=CloseOutcome.CLOSE_UNCONFIRMED;}
        catch(RuntimeException error){result=CloseOutcome.CLOSE_UNCONFIRMED;}
        if(Thread.currentThread().isInterrupted())result=CloseOutcome.CLOSE_UNCONFIRMED;
        if(result==CloseOutcome.CLOSE_UNCONFIRMED)synchronized(lock){cleanupUnconfirmed=true;refused=true;}
        return result;
    }

    @Override public void close(){
        Pool owned;boolean pending;
        synchronized(lock){
            if(outcome!=CloseOutcome.OPEN)return;
            outcome=CloseOutcome.CLOSING;owned=pool;pool=null;pending=creating||active!=0;lock.notifyAll();
            // Hikari's first lazy construction may finish after its close flag is set.
            // Defer that delegate close until the last in-flight facade borrow exits;
            // the current close remains unconfirmed, and no later handle can be lent.
            if(borrowing!=0){retiring=owned;outcome=CloseOutcome.CLOSE_UNCONFIRMED;return;}
        }
        var result=owned==null?CloseOutcome.CLOSED:shutdown(owned);
        synchronized(lock){outcome=pending||result!=CloseOutcome.CLOSED||cleanupUnconfirmed?CloseOutcome.CLOSE_UNCONFIRMED:CloseOutcome.CLOSED;}
    }
    public CloseOutcome closeOutcome(){synchronized(lock){return cleanupUnconfirmed?CloseOutcome.CLOSE_UNCONFIRMED:outcome;}}

    static void rejectHikariOverrides(){
        for(var key:System.getProperties().stringPropertyNames())if(key.equals("hikaricp.configurationFile")||key.startsWith("com.zaxxer.hikari."))throw new IllegalStateException("startup_hikari_override_unsupported");
    }

    /** Not started by construction or policy inspection; only borrow may start Hikari. */
    static final class ManagedPool implements Pool {
        private final HikariDataSource source;
        ManagedPool(){rejectHikariOverrides();source=new HikariDataSource();}
        public void configure(DataSource physical){configurePolicy(source,physical);}
        public Connection borrow()throws SQLException{return source.getConnection();}
        public CloseOutcome shutdown(){source.close();return Thread.currentThread().isInterrupted()?CloseOutcome.CLOSE_UNCONFIRMED:CloseOutcome.CLOSED;}
    }

    static void configurePolicy(HikariDataSource pool,DataSource physical){
        rejectHikariOverrides();pool.setDataSource(physical);pool.setMaximumPoolSize(10);pool.setMinimumIdle(10);
        pool.setConnectionTimeout(30000);pool.setValidationTimeout(5000);pool.setIdleTimeout(600000);pool.setMaxLifetime(1800000);pool.setKeepaliveTime(120000);
        pool.setInitializationFailTimeout(1);pool.setAutoCommit(true);pool.setReadOnly(false);pool.setRegisterMbeans(false);pool.setAllowPoolSuspension(false);
        pool.setUsername(null);pool.setPassword(null);pool.setConnectionInitSql(ApplicationRegistry.MESSAGE_LOCALE_SQL);pool.setConnectionTestQuery(null);
    }

    private static SQLFeatureNotSupportedException unsupported(){return new SQLFeatureNotSupportedException("captured_datasource_configuration_unsupported");}
    @Override public Connection getConnection(String username,String password)throws SQLException{throw unsupported();}
    @Override public PrintWriter getLogWriter(){return null;}
    @Override public void setLogWriter(PrintWriter out)throws SQLException{throw unsupported();}
    @Override public int getLoginTimeout(){return 30;}
    @Override public void setLoginTimeout(int seconds)throws SQLException{throw unsupported();}
    @Override public Logger getParentLogger()throws SQLFeatureNotSupportedException{throw unsupported();}
    @Override public <T>T unwrap(Class<T> type)throws SQLException{throw unsupported();}
    @Override public boolean isWrapperFor(Class<?> type){return false;}
}
