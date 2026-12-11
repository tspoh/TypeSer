package p.root;

import p.App;
import org.springframework.context.ApplicationContextInitializer;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.beans.factory.support.BeanDefinitionRegistry;
import org.springframework.beans.factory.support.RootBeanDefinition;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
import org.springframework.core.env.*;
import javax.sql.DataSource;
import javax.sql.XADataSource;
import java.nio.file.Path;
import java.util.*;

/** Internal typed S1 initializer. No CLI/parser, launcher adapter or database bootstrap. */
public final class SelectedStartup implements ApplicationContextInitializer<ConfigurableApplicationContext>,AutoCloseable {
    public record Input(SelectedRuntimeScope scope,SelectedRuntimeContext.DataIdentity expectedData,
                        String artifactPath,String artifactSha256,Map<String,String> fullReceiptInputs){
        public Input { Objects.requireNonNull(scope);Objects.requireNonNull(expectedData);fullReceiptInputs=Map.copyOf(fullReceiptInputs); }
        @Override public String toString(){return "SelectedStartup.Input[redacted]";}
    }
    @FunctionalInterface interface Probe {
        ExistingDatabasePreflight.Result observe(SelectedRuntimeScope scope,ExistingDatabasePreflight.CapturedTransport transport,ExistingDatabasePreflight.Connector connector);
    }
    private enum Policy { SELECTED_DEV }
    private final Input input;
    private final Probe probe;
    private final SelectedRuntimeDataSource.PoolFactory pools;
    private final ExistingDatabasePreflight.Connector connector;
    private ConfigurableEnvironment environment;
    private LocalDevSettings.Snapshot settings;
    private ExistingDatabasePreflight.CapturedTransport transport;
    private SelectedSourceInputs sources;
    private SelectedRuntimeContext.Observation initial;
    private SelectedRuntimeContext.Ingress capturedIngress;
    private boolean consumed,initialized,initializing,closed,cleanupUnconfirmed;
    private int observations;
    private SelectedRuntimeDataSource.CloseOutcome outcome=SelectedRuntimeDataSource.CloseOutcome.OPEN;
    private RuntimeException refusal;
    private SelectedRuntimeDataSource owned;

    public SelectedStartup(Input input){this(input,ExistingDatabasePreflight::observeCompatibleContext,SelectedRuntimeDataSource.ManagedPool::new,source->source.getConnection());}
    SelectedStartup(Input input,Probe probe,SelectedRuntimeDataSource.PoolFactory pools,ExistingDatabasePreflight.Connector connector){
        this.input=Objects.requireNonNull(input);this.probe=Objects.requireNonNull(probe);this.pools=Objects.requireNonNull(pools);this.connector=Objects.requireNonNull(connector);
    }

    @Override public void initialize(ConfigurableApplicationContext context){
        synchronized(this){if(initialized||closed)throw new IllegalStateException("startup_already_initialized");initialized=true;initializing=true;}
        environment=context.getEnvironment();
        try{
            validatePolicy(Policy.SELECTED_DEV);
            var root=Path.of(input.scope().request().run().scope().root());
            if(!LocalDevSettings.launchRoot().equals(root))throw new IllegalStateException("startup_root_mismatch");
            settings=input.scope().settings();
            if(!settings.sha256().equals(input.expectedData().settingsSha256()))throw new IllegalStateException("startup_settings_changed");
            LocalDevSettings.configure(environment,root,settings);
            input.scope().configureEnvironment(environment);
            capturedIngress=ingress();
            sources=new SelectedSourceInputs(input.scope(),input.fullReceiptInputs(),new SelectedSourceInputs.Artifact(input.artifactPath(),input.artifactSha256()));
            transport=ExistingDatabasePreflight.capture(input.scope(),settings,ApplicationRegistry.mcpEnabled(environment,root));
            if(!(context.getBeanFactory() instanceof DefaultListableBeanFactory factory))throw new IllegalStateException("startup_bean_factory_unsupported");
            rejectDefinitions(factory);
            initial=observe();checkExecutable();
            SelectedRuntimeContext.bind(input.scope(),environment,ingress(),input.expectedData(),initial);
            checkExecutable();
            factory.setAllowBeanDefinitionOverriding(false);
            define(factory,"selectedStartup",SelectedStartup.class,()->this,"close");
            define(factory,"selectedInstallation",App.SelectedInstallation.class,()->new App.SelectedInstallation(input.scope(),input.expectedData(),this::read,this::checkCurrent),null);
            define(factory,"dataSource",SelectedRuntimeDataSource.class,this::dataSource,"close");
            define(factory,"selectedSourceAdmission",PgPublicationSnapshots.SourceAdmission.class,
                ()->PgPublicationSnapshots.SourceAdmission.selected(this,sources),null);
            context.addBeanFactoryPostProcessor(beans->{
                if(beans.getBeanNamesForType(DataSource.class,true,false).length!=1
                        ||beans.getBeanNamesForType(XADataSource.class,true,false).length!=0
                        ||beans.getBeanNamesForType(App.SelectedInstallation.class,true,false).length!=1
                        ||beans.getBeanNamesForType(PgPublicationSnapshots.SourceAdmission.class,true,false).length!=1)throw new IllegalStateException("startup_duplicate_definition");
                checkExecutable();
            });
        }catch(RuntimeException error){throw error;}
        catch(Exception error){throw new IllegalStateException("startup_context_refused");}
        finally{synchronized(this){initializing=false;if(Thread.currentThread().isInterrupted())cleanupUnconfirmed=true;}}
    }

    private static <T>void define(BeanDefinitionRegistry registry,String name,Class<T> type,java.util.function.Supplier<T> supplier,String destroy){
        var definition=new RootBeanDefinition(type);definition.setInstanceSupplier(supplier);definition.setDestroyMethodName(destroy);registry.registerBeanDefinition(name,definition);
    }
    private static void rejectDefinitions(DefaultListableBeanFactory beans){
        for(var name:List.of("selectedStartup","selectedInstallation","dataSource","selectedSourceAdmission"))if(beans.containsBean(name)||beans.containsBeanDefinition(name))throw new IllegalStateException("startup_duplicate_definition");
        if(beans.getBeanNamesForType(DataSource.class,true,false).length!=0||beans.getBeanNamesForType(XADataSource.class,true,false).length!=0||beans.getBeanNamesForType(App.SelectedInstallation.class,true,false).length!=0)throw new IllegalStateException("startup_duplicate_definition");
        if(beans.getBeanNamesForType(PgPublicationSnapshots.SourceAdmission.class,true,false).length!=0)throw new IllegalStateException("startup_duplicate_definition");
    }
    private SelectedRuntimeContext.Ingress ingress(){return new SelectedRuntimeContext.Ingress(environment.getRequiredProperty("server.port",Integer.class),environment.getProperty("server.address"),!environment.getProperty("auth.aws-secret","").isBlank());}

    private void validatePolicy(Policy policy){
        if(policy!=Policy.SELECTED_DEV||!Arrays.equals(environment.getActiveProfiles(),new String[]{"dev"})
                ||!environment.getProperty("typeser.launcher.managed",Boolean.class,false)
                ||!input.scope().request().run().runId().equals(environment.getProperty("typeser.launcher.run-id"))
                ||!input.scope().request().actions().equals(List.of("start")))throw new IllegalStateException("startup_selected_dev_required");
        input.scope().assertCurrent();input.scope().requireEnvironment(environment);SelectedRuntimeDataSource.rejectHikariOverrides();
        if(environment.containsProperty("r1.apps.file")||!environment.getProperty("auth.aws-secret","").isBlank())throw new IllegalStateException("startup_override_unsupported");
        for(var source:environment.getPropertySources())if(source instanceof EnumerablePropertySource<?> enumerable)for(var key:enumerable.getPropertyNames()){
            var normalized=key.toLowerCase(Locale.ROOT).replace(".","").replace("-","").replace("_","");
            if(normalized.startsWith("springdatasource")&&!List.of("springdatasourceurl","springdatasourceusername","springdatasourcepassword").contains(normalized)
                    ||normalized.startsWith("springjpa")&&!normalized.equals("springjpahibernateddlauto")&&!normalized.equals("springjpaopeninview")
                    ||normalized.startsWith("springsqlinit")&&!normalized.equals("springsqlinitmode")
                    ||normalized.startsWith("springdevtools")&&!normalized.equals("springdevtoolsrestartenabled"))throw new IllegalStateException("startup_override_unsupported");
        }
        requirePolicy("spring.jpa.hibernate.ddl-auto","none");requirePolicy("spring.sql.init.mode","never");requirePolicy("spring.devtools.restart.enabled","false");
        environment.getPropertySources().addFirst(new MapPropertySource("typeserSelectedPolicy",Map.of("spring.jpa.hibernate.ddl-auto","none","spring.sql.init.mode","never","spring.devtools.restart.enabled","false")));
    }
    private void requirePolicy(String name,String expected){var value=environment.getProperty(name);if(value!=null&&!value.equals(expected))throw new IllegalStateException("startup_override_unsupported");}

    synchronized void checkCurrent(){
        observeCleanup();
        if(cleanupUnconfirmed)throw refusal==null?new IllegalStateException("startup_cleanup_unconfirmed"):refusal;
        if(closed)throw new IllegalStateException("startup_closed");
        // Read only the already owned source, before the generic input-error catch.
        // Recheck even after a prior refusal: late cleanup uncertainty takes priority.
        if(owned!=null){
            try{owned.assertAdmission();}
            catch(IllegalStateException failure){
                if(refusal==null||"cleanup_unconfirmed".equals(failure.getMessage())
                        &&!"cleanup_unconfirmed".equals(refusal.getMessage()))refusal=failure;
                throw refusal;
            }
        }
        if(refusal!=null)throw refusal;
        try{
            if(!environment.getProperty("typeser.launcher.managed",Boolean.class,false)||!input.scope().request().run().runId().equals(environment.getProperty("typeser.launcher.run-id")))throw new IllegalStateException("startup_run_changed");
            input.scope().assertCurrent();input.scope().requireEnvironment(environment);
            if(!capturedIngress.equals(ingress()))throw new IllegalStateException("startup_ingress_changed");
            if(!ApplicationRegistry.projectRoot().toString().equals(input.scope().request().run().scope().root()))throw new IllegalStateException("startup_root_mismatch");
            if(!LocalDevSettings.readSnapshot(Path.of(input.scope().request().run().scope().root())).sha256().equals(settings.sha256()))throw new IllegalStateException("startup_settings_changed");
            requirePolicy("spring.jpa.hibernate.ddl-auto","none");requirePolicy("spring.sql.init.mode","never");requirePolicy("spring.devtools.restart.enabled","false");
        }catch(RuntimeException error){refusal=new IllegalStateException("startup_inputs_changed");throw refusal;}
    }
    void checkExecutable(){checkCurrent();try{sources.check();}catch(RuntimeException error){synchronized(this){checkCurrent();refusal=new IllegalStateException("startup_source_inputs_changed");throw refusal;}}checkCurrent();}

    synchronized void requirePublicationContext(Path root,Environment supplied){
        checkCurrent();
        if(environment!=supplied||!Path.of(input.scope().request().run().scope().root()).equals(root))throw new IllegalStateException("publication_source_owner_mismatch");
    }
    synchronized void requirePublicationOwner(SelectedRuntimeDataSource source){
        checkCurrent();if(owned==null||owned!=source)throw new IllegalStateException("publication_source_owner_mismatch");
    }
    synchronized void requirePublicationTarget(EntityRootEntryPoint point,String database){
        checkCurrent();
        var declared=input.scope().request().run().database();
        var plan=input.scope().registrationPlan();
        if(declared==null||!declared.name().equals(plan.database())
                ||!declared.name().equals(input.expectedData().target().database())||!declared.name().equals(database))
            throw new IllegalStateException("publication_target_mismatch");
        if(!plan.requiredSchemaIds().contains(point.getSchema().getId())||!plan.requiredEntryIds().contains(point.getId()))
            throw new IllegalStateException("publication_selection_mismatch");
        checkCurrent();
    }
    synchronized void refusePublicationSources(){
        checkCurrent();refusal=new IllegalStateException("startup_source_inputs_changed");throw refusal;
    }

    private SelectedRuntimeContext.Observation observe(){
        synchronized(this){checkExecutable();observations++;}
        try{
            var result=probe.observe(input.scope(),transport,connector);
            // A late diagnostic cleanup failure outranks a concurrent close or input drift.
            if(result instanceof ExistingDatabasePreflight.Blocked blocked&&blocked.status().code().equals("cleanup_unconfirmed")){
                synchronized(this){cleanupUnconfirmed=true;refusal=new IllegalStateException("startup_cleanup_unconfirmed");throw refusal;}
            }
            checkExecutable();
            if(!(result instanceof ExistingDatabasePreflight.CompatibleContextObserved observed))throw new IllegalStateException("startup_observation_refused");
            var identity=new SelectedRuntimeContext.DataIdentity(observed.core().target(),observed.core().settingsSha256());
            if(!input.expectedData().equals(identity)){synchronized(this){refusal=new IllegalStateException("startup_target_changed");throw refusal;}}
            return observed.observation();
        }finally{synchronized(this){observations--;if(Thread.currentThread().isInterrupted())cleanupUnconfirmed=true;}}
    }
    private SelectedRuntimeContext.Observation read(SelectedRuntimeScope scope){
        synchronized(this){
            if(scope!=input.scope())throw new IllegalStateException("startup_scope_mismatch");checkExecutable();
            if(!consumed){consumed=true;return initial;}
        }
        return observe();
    }
    private synchronized SelectedRuntimeDataSource dataSource(){
        checkExecutable();if(owned!=null)throw new IllegalStateException("startup_datasource_duplicate");
        owned=new SelectedRuntimeDataSource(transport,input.expectedData().target(),this::checkCurrent,this::checkExecutable,pools,connector);return owned;
    }
    /** Reads only an existing source; it never resolves a bean or creates a pool. */
    private void observeCleanup(){
        if(owned!=null&&owned.closeOutcome()==SelectedRuntimeDataSource.CloseOutcome.CLOSE_UNCONFIRMED){
            cleanupUnconfirmed=true;
            if(refusal==null||!List.of("cleanup_unconfirmed","startup_cleanup_unconfirmed").contains(refusal.getMessage()))
                refusal=new IllegalStateException("cleanup_unconfirmed");
        }
        if(cleanupUnconfirmed&&(refusal==null||!List.of("cleanup_unconfirmed","startup_cleanup_unconfirmed").contains(refusal.getMessage())))
            refusal=new IllegalStateException("startup_cleanup_unconfirmed");
    }
    public synchronized SelectedRuntimeDataSource.CloseOutcome closeOutcome(){
        observeCleanup();
        return cleanupUnconfirmed?SelectedRuntimeDataSource.CloseOutcome.CLOSE_UNCONFIRMED:outcome;
    }
    @Override public void close(){
        SelectedRuntimeDataSource source;
        synchronized(this){
            if(closed)return;
            closed=true;outcome=SelectedRuntimeDataSource.CloseOutcome.CLOSING;source=owned;
            if(initializing||observations!=0||Thread.currentThread().isInterrupted())cleanupUnconfirmed=true;
        }
        boolean returned=false;
        try{if(source!=null)source.close();returned=true;}
        finally{
            synchronized(this){
                observeCleanup();
                if(!returned||Thread.currentThread().isInterrupted()
                        ||source!=null&&source.closeOutcome()!=SelectedRuntimeDataSource.CloseOutcome.CLOSED)cleanupUnconfirmed=true;
                outcome=cleanupUnconfirmed?SelectedRuntimeDataSource.CloseOutcome.CLOSE_UNCONFIRMED:SelectedRuntimeDataSource.CloseOutcome.CLOSED;
            }
        }
    }
}
