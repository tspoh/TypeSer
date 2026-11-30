package p.dev;

import jakarta.servlet.AsyncContext;
import jakarta.servlet.AsyncEvent;
import jakarta.servlet.AsyncListener;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.context.annotation.Profile;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Component;
import p.root.ApplicationRegistry;

import java.io.IOException;
import java.io.InputStreamReader;
import java.io.PrintWriter;
import java.io.Reader;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Duration;

/** Private inherited stdin control only; this host has no HTTP process-control endpoint. */
@Component
@Profile("dev")
@ConditionalOnProperty(name = "typeser.launcher.managed", havingValue = "true")
public final class LauncherLifecycle {
    private final LauncherAdmission admission;
    private final String root;
    private final String runId;
    private final p.root.EventJournal journal;
    private final ConfigurableApplicationContext context;
    private boolean started,selectedTerminal,selectedOutputFailed;
    private String selectedFailure;

    @Autowired
    public LauncherLifecycle(Environment environment, p.root.EventJournal journal, ConfigurableApplicationContext context) {
        this(ApplicationRegistry.projectRoot().toString(), environment.getRequiredProperty("typeser.launcher.run-id"), new LauncherAdmission(), journal, context);
    }

    LauncherLifecycle(String root, String runId, LauncherAdmission admission, p.root.EventJournal journal, ConfigurableApplicationContext context) {
        if (!runId.matches("[a-f0-9-]{36}")) throw new IllegalArgumentException("Invalid managed run identity");
        this.root = root;
        this.runId = runId;
        this.admission = admission;
        this.journal = java.util.Objects.requireNonNull(journal);
        this.context = java.util.Objects.requireNonNull(context);
    }

    public static void startIfManaged(ConfigurableApplicationContext context) {
        var lifecycle = context.getBeanProvider(LauncherLifecycle.class).getIfAvailable();
        if (lifecycle != null) lifecycle.start();
    }

    private synchronized void start() {
        if (started) throw new IllegalStateException("Managed control already started");
        started = true;
        // Keep the existing control thread alive through Spring close and its final acknowledgement.
        Thread.ofPlatform().name("typeser-managed-stdin").start(() -> {
            try {
                control(new InputStreamReader(System.in, StandardCharsets.UTF_8), new PrintWriter(System.out, true, StandardCharsets.UTF_8));
            } catch (IOException error) {
                // Do not print incoming control text or invent a completed shutdown.
                System.getLogger(getClass().getName()).log(System.Logger.Level.ERROR, "Managed owner channel failed; no process was force-stopped");
            }
        });
    }

    public LauncherAdmission.Lease enter() { return admission.enter(); }
    public boolean accepting() { return admission.accepting(); }
    public String runId() { return runId; }


    /** Only the trusted selected entry chooses this protocol. The original Reader remains the owner. */
    public static void startSelected(ConfigurableApplicationContext context,p.root.SelectedProcessInput.StartControl control,
                                     Reader input,PrintWriter output,p.root.SelectedStartup startup)throws IOException {
        var lifecycle=context.getBean(LauncherLifecycle.class);
        lifecycle.beginSelected(context,control,startup);
        lifecycle.controlSelected(control,input,output,startup);
    }

    /** Startup refusal after context activation uses the same drain, without ready2 or another stdin read. */
    public static void abortSelected(ConfigurableApplicationContext context,p.root.SelectedProcessInput.StartControl control,
                                     PrintWriter output,p.root.SelectedStartup startup)throws IOException {
        var lifecycle=context.getBean(LauncherLifecycle.class);
        lifecycle.beginSelected(context,control,startup);
        lifecycle.stopSelected(output,control,startup,null,"startup_refused");
    }

    private synchronized void beginSelected(ConfigurableApplicationContext context,p.root.SelectedProcessInput.StartControl control,
                                            p.root.SelectedStartup startup){
        if(started||this.context!=context||!root.equals(control.root().toString())
                ||!runId.equals(control.runId())||context.getBean(p.root.SelectedStartup.class)!=startup)
            throw new IllegalStateException("selected_control_owner_mismatch");
        started=true;
    }

    void controlSelected(p.root.SelectedProcessInput.StartControl control,Reader input,PrintWriter output,
                         p.root.SelectedStartup startup)throws IOException {
        if(selectedTerminal)throw new IOException("selected_control_closed");
        if(!root.equals(control.root().toString())||!runId.equals(control.runId())
                ||!control.capability().matches("[a-f0-9]{64}")||!control.nonce().matches("[a-f0-9]{32}")
                ||!control.startRequestId().matches("[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}"))
            throw new IllegalStateException("selected_control_owner_mismatch");
        try{
            emitSelected(output,control,"ready2",java.util.Map.of("requestId",control.startRequestId(),"startRequestId",control.startRequestId(),
                    "pid",ProcessHandle.current().pid(),"quickStartReady",false));
            while(true){
                var line=p.root.SelectedProcessInput.startLine(input);
                if(line==null){stopSelected(output,control,startup,null,"owner_channel_closed");return;}
                var command=line.split("\\t",-1);
                if(command.length!=4||!command[0].equals("STOP2")||!command[1].matches("[a-f0-9]{64}")
                        ||!command[2].matches("[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}")
                        ||command[2].equals(control.startRequestId())||command[2].equals(runId)
                        ||!command[3].equals(control.nonce())
                        ||!MessageDigest.isEqual(command[1].getBytes(StandardCharsets.US_ASCII),control.capability().getBytes(StandardCharsets.US_ASCII))){
                    selectedFailure="invalid_control";
                    emitSelected(output,control,"control_refused2",java.util.Map.of("reason","invalid_capability_or_command"));
                    continue;
                }
                stopSelected(output,control,startup,command[2],selectedFailure);return;
            }
        }catch(IOException|RuntimeException|Error failure){
            if(!selectedTerminal){
                try{stopSelected(output,control,startup,null,"owner_channel_failed");}
                catch(IOException channelFailure){throw new IOException("selected_control_failed");}
            }
            throw new IOException("selected_control_failed");
        }
    }

    private void stopSelected(PrintWriter output,p.root.SelectedProcessInput.StartControl control,
                              p.root.SelectedStartup startup,String requestId,String failure)throws IOException {
        if(selectedTerminal)throw new IOException("selected_control_closed");
        selectedTerminal=true;
        admission.close();
        selectedNotice(output,control,"admission_closed2",requestId);
        try{
            if(!admission.closeAndAwait(Duration.ofSeconds(30))){selectedResult(output,control,startup,requestId,false,false,"in_flight_timeout");return;}
        }catch(InterruptedException interrupted){
            Thread.currentThread().interrupt();
            selectedResult(output,control,startup,requestId,false,false,"admission_wait_interrupted");return;
        }
        if(Thread.currentThread().isInterrupted()){selectedResult(output,control,startup,requestId,false,false,"admission_wait_interrupted");return;}
        selectedNotice(output,control,"admission_drained2",requestId);
        try{journal.close();}
        catch(java.sql.SQLException|RuntimeException|Error error){selectedResult(output,control,startup,requestId,false,false,"journal_drain_unavailable");return;}
        try{startup.close();}
        catch(RuntimeException|Error error){selectedResult(output,control,startup,requestId,true,false,"source_close_failed");return;}
        if(startup.closeOutcome()!=p.root.SelectedRuntimeDataSource.CloseOutcome.CLOSED||Thread.currentThread().isInterrupted()){
            selectedResult(output,control,startup,requestId,true,false,"source_close_unconfirmed");return;
        }
        try{context.close();}
        catch(RuntimeException|Error error){selectedResult(output,control,startup,requestId,true,false,"host_close_failed");return;}
        // Context destroy may discover a late component failure; never upgrade it by assuming process exit.
        if(startup.closeOutcome()!=p.root.SelectedRuntimeDataSource.CloseOutcome.CLOSED||Thread.currentThread().isInterrupted())
            failure="source_close_unconfirmed";
        selectedResult(output,control,startup,requestId,true,true,failure);
    }

    private void selectedNotice(PrintWriter output,p.root.SelectedProcessInput.StartControl control,String event,String requestId){
        var fields=new java.util.LinkedHashMap<String,Object>();fields.put("requestId",requestId);fields.put("journalComplete",false);
        try{emitSelected(output,control,event,fields);}catch(IOException failure){selectedOutputFailed=true;}
    }
    private void selectedResult(PrintWriter output,p.root.SelectedProcessInput.StartControl control,p.root.SelectedStartup startup,
                                String requestId,boolean journalComplete,boolean contextClosed,String failure)throws IOException {
        var poolClosed=startup.closeOutcome()==p.root.SelectedRuntimeDataSource.CloseOutcome.CLOSED;
        if(selectedOutputFailed)failure="owner_output_failed";
        if(requestId==null&&failure==null)failure="owner_channel_closed";
        boolean awaiting=failure==null&&requestId!=null&&journalComplete&&poolClosed&&contextClosed;
        var fields=new java.util.LinkedHashMap<String,Object>();fields.put("requestId",requestId);fields.put("complete",false);
        fields.put("journalComplete",journalComplete);fields.put("poolComponent",poolClosed?"closed":"unconfirmed");
        fields.put("contextCloseReturned",contextClosed);fields.put("phase",awaiting?"awaiting_process_exit":"incomplete");
        if(!awaiting)fields.put("reason",failure==null?"component_close_unconfirmed":failure);
        emitSelected(output,control,"stop_result2",fields);
    }
    private void emitSelected(PrintWriter output,p.root.SelectedProcessInput.StartControl control,String event,
                              java.util.Map<String,Object> fields)throws IOException {
        if(selectedOutputFailed||output.checkError()){selectedOutputFailed=true;throw new IOException("selected_output_failed");}
        var value=new java.util.LinkedHashMap<String,Object>();value.put("event",event);value.put("version",2);
        value.put("root",root);value.put("runId",runId);value.put("nonce",control.nonce());value.putAll(fields);
        var line="TYPESER_CONTROL "+new com.fasterxml.jackson.databind.ObjectMapper().writeValueAsString(value);
        if(line.getBytes(StandardCharsets.UTF_8).length+1>8192){selectedOutputFailed=true;throw new IOException("selected_output_failed");}
        output.println(line);output.flush();
        if(output.checkError()){selectedOutputFailed=true;throw new IOException("selected_output_failed");}
    }

    public void holdAsync(AsyncContext context, LauncherAdmission.Lease lease) {
        var listener = new AsyncListener() {
            @Override public void onComplete(AsyncEvent event) { lease.close(); }
            @Override public void onTimeout(AsyncEvent event) { /* Still admitted until completion, including error dispatch. */ }
            @Override public void onError(AsyncEvent event) { /* An error notification is not completion. */ }
            @Override public void onStartAsync(AsyncEvent event) { event.getAsyncContext().addListener(this); }
        };
        try { context.addListener(listener); }
        catch (IllegalStateException completed) { lease.close(); }
    }

    void control(Reader input, PrintWriter output) throws IOException {
        var hello = boundedLine(input);
        var fields = hello == null ? new String[0] : hello.split("\\t", -1);
        if (fields.length != 3 || !fields[0].equals("HELLO") || !fields[1].equals(runId) || !fields[2].matches("[a-f0-9]{64}")) {
            emit(output, "control_refused", "\"reason\":\"invalid_handshake\"");
            return;
        }
        var capability = fields[2];
        emit(output, "ready", "\"pid\":" + ProcessHandle.current().pid());
        while (true) {
            var line = boundedLine(input);
            if (line == null) {
                stop(output, "owner_channel_closed", null);
                return;
            }
            var command = line.split("\\t", -1);
            if (command.length != 3 || !command[0].equals("STOP") || !command[1].matches("[a-f0-9]{64}")
                    || !command[2].matches("[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}")
                    || !MessageDigest.isEqual(command[1].getBytes(StandardCharsets.US_ASCII), capability.getBytes(StandardCharsets.US_ASCII))) {
                emit(output, "control_refused", "\"reason\":\"invalid_capability_or_command\"");
                continue;
            }
            if (stop(output, "journal_drain_unavailable", command[2])) return;
        }
    }

    private boolean stop(PrintWriter output, String reason, String requestId) {
        var correlation = "\"requestId\":" + (requestId == null ? "null" : "\"" + requestId + "\"") + ",";
        admission.close();
        emit(output, "admission_closed", correlation + "\"journalComplete\":false");
        try {
            if (!admission.closeAndAwait(Duration.ofSeconds(30))) {
                emit(output, "stop_result", correlation + "\"complete\":false,\"reason\":\"in_flight_timeout\",\"journalComplete\":false");
                return false;
            }
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            emit(output, "stop_result", correlation + "\"complete\":false,\"reason\":\"admission_wait_interrupted\",\"journalComplete\":false");
            return false;
        }
        emit(output, "admission_drained", correlation + "\"httpAndPgWorkComplete\":true,\"journalComplete\":false");
        try { journal.close(); }
        catch (java.sql.SQLException | RuntimeException | Error failure) {
            emit(output, "stop_result", correlation + "\"complete\":false,\"reason\":\"" + reason + "\",\"journalComplete\":false");
            return false;
        }
        try { context.close(); }
        catch (RuntimeException | Error failure) {
            emit(output, "stop_result", correlation + "\"complete\":false,\"reason\":\"host_close_failed\",\"journalComplete\":true");
            return false;
        }
        emit(output, "stop_result", correlation + "\"complete\":true,\"journalComplete\":true");
        return true;
    }

    private String boundedLine(Reader input) throws IOException {
        var line = new StringBuilder();
        while (line.length() <= 512) {
            var character = input.read();
            if (character == -1) return line.isEmpty() ? null : line.toString();
            if (character == '\n') return line.toString();
            if (character != '\r') line.append((char) character);
        }
        throw new IOException("Managed control line exceeds limit");
    }

    private void emit(PrintWriter output, String event, String fields) {
        var escapedRoot = root.replace("\\", "\\\\").replace("\"", "\\\"");
        output.println("TYPESER_CONTROL {\"event\":\"" + event + "\",\"runId\":\"" + runId + "\",\"root\":\"" + escapedRoot + "\"," + fields + "}");
        output.flush();
    }
}
