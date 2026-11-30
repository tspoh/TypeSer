package p.root;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.boot.web.server.context.WebServerApplicationContext;
import p.App;
import p.dev.LauncherLifecycle;

import java.io.IOException;
import java.io.PrintWriter;
import java.io.Reader;
import java.util.LinkedHashMap;
import java.util.Objects;

/** One selected JVM entry owns its descriptor, reader, initializer and eventual context. */
public final class SelectedProcessEntry {
    @FunctionalInterface interface Host {
        ConfigurableApplicationContext start(SelectedStartup owner);
    }
    private final SelectedProcessInput.StartInput input;
    private final Reader reader;
    private final PrintWriter output;
    private final SelectedStartup startup;
    private ConfigurableApplicationContext context;

    SelectedProcessEntry(SelectedProcessInput.StartInput input,Reader reader,PrintWriter output,SelectedStartup startup) {
        this.input=Objects.requireNonNull(input);this.reader=Objects.requireNonNull(reader);
        this.output=Objects.requireNonNull(output);this.startup=Objects.requireNonNull(startup);
    }
    public static void run(SelectedProcessInput.StartDispatch dispatch,Reader reader,PrintWriter output) {
        var input=SelectedProcessInput.readStart(dispatch,reader);
        new SelectedProcessEntry(input,reader,output,new SelectedStartup(input.startup()))
                .execute(owner->App.selectedApplication(owner).run("--spring.profiles.active=dev"));
    }

    void execute(Host host) {
        boolean handedToLifecycle=false;
        try {
            emitConsumed();
            context=Objects.requireNonNull(host.start(startup));
            requireReady(context);
            handedToLifecycle=true;
            // Synchronous on the owning main thread: no second stdin wrapper or reader worker.
            LauncherLifecycle.startSelected(context,input.control(),reader,output,startup);
        }catch(Exception|Error failure){
            if(!handedToLifecycle||failure instanceof IllegalStateException&&"selected_control_owner_mismatch".equals(failure.getMessage())){
                if(context!=null){
                    // A returned active host may already own admitted HTTP/async/PG work.
                    // Only its lifecycle can drain and close it; failure must not fall through to direct close.
                    if(context.isActive()){
                        try{LauncherLifecycle.abortSelected(context,input.control(),output,startup);}
                        catch(Exception|Error abortFailure){throw new IllegalStateException("selected_start_cleanup_unconfirmed");}
                    }
                    if(context.isActive()||startup.closeOutcome()!=SelectedRuntimeDataSource.CloseOutcome.CLOSED)
                        throw new IllegalStateException("selected_start_cleanup_unconfirmed");
                }else{
                    try{startup.close();}catch(RuntimeException|Error closeFailure){throw new IllegalStateException("selected_start_cleanup_unconfirmed");}
                    if(startup.closeOutcome()!=SelectedRuntimeDataSource.CloseOutcome.CLOSED)
                        throw new IllegalStateException("selected_start_cleanup_unconfirmed");
                }
            }
            throw new IllegalStateException("selected_start_failed");
        }
    }

    void requireReady(ConfigurableApplicationContext context) {
        startup.checkExecutable();
        if(!context.isActive()||context.getBean(SelectedStartup.class)!=startup
                ||!(context instanceof WebServerApplicationContext host)||host.getWebServer()==null
                ||host.getWebServer().getPort()!=context.getEnvironment().getRequiredProperty("server.port",Integer.class))
            throw new IllegalStateException("selected_context_not_ready");
        var installation=context.getBean(App.SelectedInstallation.class);
        if(installation.initialStart()!=input.scope()||!installation.expectedData().equals(input.expectedData()))
            throw new IllegalStateException("selected_context_not_ready");
        var app=context.getBean(App.AppCtx.class);
        if(app.getSpringContext()!=context||app.root()==null)throw new IllegalStateException("selected_context_not_ready");
        app.root().entryPoints();
        var source=context.getBean(SelectedRuntimeDataSource.class);
        var admission=context.getBean(PgPublicationSnapshots.SourceAdmission.class);
        admission.context(input.dispatch().root(),context.getEnvironment());admission.requireOwner(source);
        var lifecycle=context.getBean(LauncherLifecycle.class);
        if(!lifecycle.accepting()||!lifecycle.runId().equals(input.dispatch().runId()))
            throw new IllegalStateException("selected_context_not_ready");
        startup.checkExecutable();
    }

    private void emitConsumed()throws IOException {
        var event=new LinkedHashMap<String,Object>();
        event.put("event","inputs_consumed2");event.put("version",2);event.put("root",input.dispatch().root().toString());
        event.put("runId",input.dispatch().runId());event.put("requestId",input.startRequestId());event.put("startRequestId",input.startRequestId());
        event.put("nonce",input.nonce());event.put("frameSha256",input.frameSha256());
        if(output.checkError())throw new IOException("selected_output_failed");
        var line="TYPESER_CONTROL "+new ObjectMapper().writeValueAsString(event);
        if(line.getBytes(java.nio.charset.StandardCharsets.UTF_8).length+1>8192)throw new IOException("selected_output_failed");
        output.println(line);output.flush();
        if(output.checkError())throw new IOException("selected_output_failed");
    }
}
