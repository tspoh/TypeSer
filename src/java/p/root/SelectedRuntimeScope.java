package p.root;

import com.fasterxml.jackson.core.JsonParser;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.core.env.Environment;

import java.nio.file.Path;
import java.security.MessageDigest;
import java.util.*;

/** Staged dev-only protocol/plan. Not wired to App, JDBC, routing, bootstrap or a launch command. */
public final class SelectedRuntimeScope {
    public record Scope(int format,String root,String environment,String registrySha256,List<String> configurations,
                        List<String> applications,String scopeId) {
        public Scope { configurations=List.copyOf(configurations);applications=List.copyOf(applications); }
    }
    public record Database(String host,int port,String name) {}
    public record RunScope(int format,String kind,String runId,Scope scope,Database database,String runScopeId) {}
    public record ActionRequest(int format,String kind,String requestId,RunScope run,List<String> actions,String actionId) {
        public ActionRequest { actions=List.copyOf(actions); }
    }
    public record Destination(String schema,String configurator,String application) {}
    public record Readiness(List<String> missingSchemaIds,List<Integer> missingEntryIds) {
        public Readiness { missingSchemaIds=List.copyOf(missingSchemaIds);missingEntryIds=List.copyOf(missingEntryIds); }
        public boolean ready() { return missingSchemaIds.isEmpty()&&missingEntryIds.isEmpty(); }
    }
    /** Immutable scalar leaves. Carrier construction does not validate legacy tombstone route fields. */
    public record SchemaRow(String id,Integer localNumber,String authOrigin) {
        static SchemaRow copy(EntitySchema row){return new SchemaRow(row.getId(),row.getLocalNumber(),row.getAuthOrigin());}
        EntitySchema detached(){if(localNumber==null)throw new IllegalStateException("schema_registration_mismatch");var row=new EntitySchema();row.setId(id);row.setLocalNumber(localNumber);row.setAuthOrigin(authOrigin);return row;}
    }
    public record EntryRow(Integer id,Short siteId,String schemaId,String modeText,Boolean deleted,UUID bundle,String origin,SchemaRow linkedSchema) {
        static EntryRow copy(EntityRootEntryPoint row){return new EntryRow(row.getId(),row.getSiteId()==null?null:row.getSiteId().shortValue(),row.getSchema()==null?null:row.getSchema().getId(),row.getRequestMode()==null?null:row.getRequestMode().name(),row.getDeleted(),row.getSecret(),row.getOrigin(),row.getSchema()==null?null:SchemaRow.copy(row.getSchema()));}
        private EntityRootEntryPoint detachedActive(){
            if(!Objects.equals(schemaId,linkedSchema==null?null:linkedSchema.id())||siteId!=null&&(siteId<Byte.MIN_VALUE||siteId>Byte.MAX_VALUE))throw new IllegalStateException("entry_registration_mismatch");
            Enums.RequestMode mode=null;
            if(modeText!=null)try{mode=Enums.RequestMode.valueOf(modeText);}catch(IllegalArgumentException error){throw new IllegalStateException("entry_registration_mismatch");}
            var row=new EntityRootEntryPoint();row.setId(id);row.setSiteId(siteId==null?null:siteId.byteValue());row.setSchema(linkedSchema==null?null:linkedSchema.detached());row.setRequestMode(mode);row.setDeleted(deleted);row.setSecret(bundle);row.setOrigin(origin);return row;
        }
    }
    public record RegistrationSnapshot(List<SchemaRow> schemas,List<EntryRow> entries) {
        public RegistrationSnapshot {schemas=List.copyOf(schemas);entries=List.copyOf(entries);}
        public static RegistrationSnapshot copyOf(List<EntitySchema> schemas,List<EntityRootEntryPoint> entries){return new RegistrationSnapshot(schemas.stream().map(SchemaRow::copy).toList(),entries.stream().map(EntryRow::copy).toList());}
    }
    private final Path root;
    private final ApplicationRegistry registry;
    private final ApplicationCatalog.Source source;
    private final ApplicationCatalog catalog;
    private final ApplicationRegistryInstaller.Input registrations;
    private final ApplicationRegistry.Selection selection;
    private final ActionRequest request;

    private SelectedRuntimeScope(Path root,ApplicationCatalog catalog,ApplicationCatalog.Source source,ActionRequest request) {
        this.catalog=catalog;
        this.root=root;this.source=source;this.registry=source.registry();this.request=request;
        this.selection=new ApplicationRegistry.Selection("dev","dev",registry.environments().get("dev"),true);
        this.registrations=ApplicationRegistryInstaller.input(registry,selection);
    }
    public ActionRequest request() { return request; }

    ApplicationCatalog.Source source(){return source;}
    Set<Path> manifestFiles(){return catalog.manifestFiles();}
    LocalDevSettings.Snapshot settings(){return LocalDevSettings.readSnapshot(root);}

    /** Only selected schema roots are mutable. Application paths may be nested or shared auth. */
    List<String> authoringRoots() {
        assertCurrent();
        return request.run().scope().configurations().stream().map(name -> registry.schemas().get(name).sourcePath()).toList();
    }

    void configureEnvironment(org.springframework.core.env.ConfigurableEnvironment environment) {
        assertCurrent();
        requireEnvironment(environment);
        ApplicationRegistry.configureServerPort(environment, selection);
    }

    public static SelectedRuntimeScope read(Path specifiedRoot,String expectedRunId,String json) {
        try {
            var root=ApplicationRegistry.physicalProjectRoot(specifiedRoot);
            var mapper=new ObjectMapper().enable(JsonParser.Feature.STRICT_DUPLICATE_DETECTION)
                    .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS).enable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES);
            ActionRequest request;
            try {
                var tree=mapper.readTree(json);strictWireTypes(tree);
                request=mapper.treeToValue(tree,ActionRequest.class);
            }catch(Exception error){throw new IllegalStateException("runtime_intent_invalid");}
            var run=request.run();
            if(!run.runId().matches("[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}")
                ||!request.requestId().matches("[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}"))throw new IllegalStateException("runtime_intent_invalid");
            if(!run.runId().equals(expectedRunId))throw new IllegalStateException("runtime_run_mismatch");
            var order=List.of("check","settings","build","bootstrap","start","first-publication");
            if(request.actions().isEmpty()||request.actions().size()!=new HashSet<>(request.actions()).size()
                ||!order.containsAll(request.actions())||!order.stream().filter(request.actions()::contains).toList().equals(request.actions()))throw new IllegalStateException("runtime_actions_invalid");
            var db=run.database();
            if(db!=null&&(!List.of("localhost","127.0.0.1","::1").contains(db.host())||db.port()<1||db.port()>65535
                ||!db.name().matches("[a-z_][a-z0-9_]{0,62}")))throw new IllegalStateException("runtime_database_invalid");
            var catalog=new ApplicationCatalog(root);
            var source=catalog.selected(run.scope().configurations());
            var registry = source.registry();
            var registryDigest = catalog.digest();
            var deployment=registry.environments().get("dev");
            if(deployment==null||!"dev".equals(deployment.authoringProfile())||deployment.runtimeProfile()!=null)throw new IllegalStateException("selected_environment_invalid");
            var configs=run.scope().configurations();
            if(configs.isEmpty()||new HashSet<>(configs).size()!=configs.size()||!configs.stream().sorted().toList().equals(configs)
                ||configs.stream().anyMatch(name->!registry.schemas().containsKey(name)||!registry.schemas().get(name).targets().containsKey("dev")))throw new IllegalStateException("selected_configuration_invalid");
            var applications=registry.applications().entrySet().stream().filter(entry->configs.contains(entry.getValue().schema()) && entry.getValue().targets().containsKey("dev")).map(Map.Entry::getKey).sorted().toList();
            if(configs.stream().anyMatch(name->applications.stream().noneMatch(key->registry.applications().get(key).schema().equals(name))))throw new IllegalStateException("selected_configuration_invalid");
            var identity=scopeIdentity(root.toString(),registryDigest,configs,applications);
            var scope=new Scope(1,root.toString(),"dev",registryDigest,configs,applications,sha256(mapper.writeValueAsBytes(identity)));
            if(!scope.equals(run.scope()))throw new IllegalStateException("runtime_scope_mismatch");
            var runIdentity=new LinkedHashMap<String,Object>();runIdentity.put("format",1);runIdentity.put("kind","selected-runtime-scope");
            runIdentity.put("runId",run.runId());runIdentity.put("scope",scopeMap(scope));
            if(db==null)runIdentity.put("database",null);else{var target=new LinkedHashMap<String,Object>();target.put("host",db.host());target.put("port",db.port());target.put("name",db.name());runIdentity.put("database",target);}
            if(!sha256(mapper.writeValueAsBytes(runIdentity)).equals(run.runScopeId()))throw new IllegalStateException("runtime_run_scope_identity_mismatch");
            var actionIdentity=new LinkedHashMap<String,Object>();actionIdentity.put("format",1);actionIdentity.put("kind","selected-runtime-action");
            actionIdentity.put("requestId",request.requestId());actionIdentity.put("runScopeId",run.runScopeId());actionIdentity.put("actions",request.actions());
            if(!sha256(mapper.writeValueAsBytes(actionIdentity)).equals(request.actionId()))throw new IllegalStateException("runtime_action_identity_mismatch");
            return new SelectedRuntimeScope(root,catalog,source,request);
        }catch(IllegalStateException error){throw error;}
        catch(Exception error){throw new IllegalStateException("runtime_scope_unavailable");}
    }

    private static void objectFields(com.fasterxml.jackson.databind.JsonNode node,String... keys) {
        if(node==null||!node.isObject()||node.size()!=keys.length)throw new IllegalArgumentException();
        for(var key:keys)if(!node.has(key))throw new IllegalArgumentException();
    }
    private static void strings(com.fasterxml.jackson.databind.JsonNode node,String... keys) {
        for(var key:keys)if(!node.get(key).isTextual())throw new IllegalArgumentException();
    }
    private static void stringArray(com.fasterxml.jackson.databind.JsonNode node) {
        if(!node.isArray())throw new IllegalArgumentException();for(var item:node)if(!item.isTextual())throw new IllegalArgumentException();
    }
    private static void one(com.fasterxml.jackson.databind.JsonNode node) {
        // Match JSON.parse/Number semantics: numeric 1.0 is 1; strings and fractional values refuse.
        if(!node.isNumber()||node.doubleValue()!=1)throw new IllegalArgumentException();
    }
    private static void strictWireTypes(com.fasterxml.jackson.databind.JsonNode tree) {
        objectFields(tree,"format","kind","requestId","run","actions","actionId");one(tree.get("format"));strings(tree,"kind","requestId","actionId");
        if(!tree.get("kind").textValue().equals("selected-runtime-action"))throw new IllegalArgumentException();stringArray(tree.get("actions"));
        var run=tree.get("run");objectFields(run,"format","kind","runId","scope","database","runScopeId");one(run.get("format"));strings(run,"kind","runId","runScopeId");
        if(!run.get("kind").textValue().equals("selected-runtime-scope"))throw new IllegalArgumentException();
        var scope=run.get("scope");objectFields(scope,"format","root","environment","registrySha256","configurations","applications","scopeId");one(scope.get("format"));
        strings(scope,"root","environment","registrySha256","scopeId");stringArray(scope.get("configurations"));stringArray(scope.get("applications"));
        var db=run.get("database");if(!db.isNull()){
            objectFields(db,"host","port","name");strings(db,"host","name");var port=db.get("port");
            if(!port.isNumber()||!Double.isFinite(port.doubleValue())||port.doubleValue()!=Math.rint(port.doubleValue())
                ||port.doubleValue()<1||port.doubleValue()>65535)throw new IllegalArgumentException();
        }
    }

    private static Map<String,Object> scopeIdentity(String root,String registrySha,List<String> configs,List<String> apps) {
        var result=new LinkedHashMap<String,Object>();result.put("format",1);result.put("root",root);result.put("environment","dev");
        result.put("registrySha256",registrySha);result.put("configurations",configs);result.put("applications",apps);return result;
    }
    private static Map<String,Object> scopeMap(Scope scope) {
        var result=new LinkedHashMap<>(scopeIdentity(scope.root(),scope.registrySha256(),scope.configurations(),scope.applications()));result.put("scopeId",scope.scopeId());return result;
    }
    private static String sha256(byte[] bytes) throws java.security.NoSuchAlgorithmException {return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));}

    public void assertCurrent() {
        try {
            if(!ApplicationRegistry.physicalProjectRoot(root).equals(root))throw new IllegalStateException("runtime_scope_drift");
            catalog.assertCurrent();
        }
        catch(IllegalStateException error){throw error;}catch(Exception error){throw new IllegalStateException("runtime_scope_drift");}
    }
    public void requireEnvironment(Environment environment) {
        var actual=registry.select(environment);
        if(!actual.environment().equals("dev")||!actual.profile().equals("dev")||!actual.authoring())throw new IllegalStateException("runtime_profile_mismatch");
    }

    ApplicationRegistryInstaller.Input registrationPlan() {
        assertCurrent();
        var expected=registrations;
        var ids=registry.applications().entrySet().stream().filter(entry->request.run().scope().applications().contains(entry.getKey()))
            .map(entry->entry.getValue().targets().get("dev").entryPointId()).sorted().toList();
        var required=new ArrayList<Integer>();required.add(0);required.addAll(ids);
        var bootstrap=request.actions().contains("bootstrap");
        // A scope-only projection may omit the endpoint; JDBC separately requires an explicit target.
        var database=request.run().database();
        return new ApplicationRegistryInstaller.Input(1,database==null?expected.database():database.name(),expected.expectedSchemas(),
            expected.expectedEntries(),request.run().scope().configurations(),required,
            bootstrap?request.run().scope().configurations():List.of(),bootstrap?required:List.of());
    }

    public Readiness validateExisting(List<EntitySchema> schemas,List<EntityRootEntryPoint> entries) {
        var plan=registrationPlan();return validateExisting(RegistrationSnapshot.copyOf(schemas,entries),plan);
    }

    public Readiness validateExisting(RegistrationSnapshot snapshot) {
        return validateExisting(snapshot,registrationPlan());
    }

    private Readiness validateExisting(RegistrationSnapshot snapshot,ApplicationRegistryInstaller.Input plan) {
        var schemaNames=new HashSet<String>();var entryIds=new HashSet<Integer>();
        for(var value:snapshot.schemas()){
            var schema=value.detached();
            schema.validateIdentity();schema.authenticationOrigin();
            var expected=plan.expectedSchemas().stream().filter(row->row.id().equals(schema.getId())).findFirst().orElseThrow(()->new IllegalStateException("schema_registration_mismatch"));
            if(!schemaNames.add(schema.getId())||schema.getLocalNumber()!=expected.localNumber()||!Objects.equals(schema.getAuthOrigin(),expected.authOrigin()))throw new IllegalStateException("schema_registration_mismatch");
        }
        for(var value:snapshot.entries()){
            if(value.id()==null||value.deleted()==null||!entryIds.add(value.id()))throw new IllegalStateException("entry_registration_mismatch");
            var expected=plan.expectedEntries().stream().filter(row->row.id()==value.id()).findFirst();
            if(value.deleted()){if(expected.isPresent())throw new IllegalStateException("declared_entry_deleted");continue;}
            var entry=value.detachedActive();
            entry.validate();
            if(expected.isEmpty())throw new IllegalStateException("entry_registration_mismatch");var row=expected.get();
            if(!Objects.equals(entry.getSiteId(),(byte)row.siteId())||!Objects.equals(entry.getSchema()==null?null:entry.getSchema().getId(),row.schema())
                ||!Objects.equals(entry.getRequestMode()==null?null:entry.getRequestMode().name(),row.requestMode())||!Objects.equals(entry.getOrigin(),row.origin()))throw new IllegalStateException("entry_registration_mismatch");
        }
        var missingSchemas=plan.requiredSchemaIds().stream().filter(name->!schemaNames.contains(name)).toList();
        var missingEntries=plan.requiredEntryIds().stream().filter(id->!entryIds.contains(id)).toList();
        var result=new Readiness(missingSchemas,missingEntries);
        if(!result.ready()&&!request.actions().contains("bootstrap"))throw new IllegalStateException("selected_registration_missing");return result;
    }

    public List<EntityRootEntryPoint> activeEntryPoints(Environment environment,List<EntitySchema> schemas,List<EntityRootEntryPoint> points) {
        requireEnvironment(environment);return activeEntryPoints(RegistrationSnapshot.copyOf(schemas,points));
    }

    public List<EntityRootEntryPoint> activeEntryPoints(Environment environment,RegistrationSnapshot snapshot) {
        requireEnvironment(environment);return activeEntryPoints(snapshot);
    }

    private List<EntityRootEntryPoint> activeEntryPoints(RegistrationSnapshot snapshot) {
        if(!validateExisting(snapshot).ready())throw new IllegalStateException("selected_registration_missing");
        var required=registrationPlan().requiredEntryIds();
        var points=snapshot.entries().stream().filter(value->Boolean.FALSE.equals(value.deleted())&&required.contains(value.id())).map(EntryRow::detachedActive).toList();
        return List.copyOf(registry.selectRoutes(selection,points));
    }

    public List<Destination> destinations() {
        var result=new ArrayList<Destination>();
        for(var schema:request.run().scope().configurations()){
            var dba=schema+".dba";var app=registry.schemas().get(schema).primary(schema);
            var matches=request.run().scope().applications().stream().filter(key->registry.applications().get(key).schema().equals(schema)&&registry.applications().get(key).requestMode().equals("dba")).toList();
            if(!matches.equals(List.of(dba))||!request.run().scope().applications().contains(app)||!registry.applications().get(app).schema().equals(schema))throw new IllegalStateException("first_start_destination_contract_mismatch");
            result.add(new Destination(schema,dba,app));
        }
        return List.copyOf(result);
    }

    public Map<String,Object> summary() {
        var plan=registrationPlan();var result=new LinkedHashMap<String,Object>();
        result.put("scopeId",request.run().scope().scopeId());result.put("runScopeId",request.run().runScopeId());result.put("actionId",request.actionId());result.put("runId",request.run().runId());
        result.put("configurations",request.run().scope().configurations());result.put("applications",request.run().scope().applications());
        result.put("fullExpectedSchemas",plan.expectedSchemas().stream().map(ApplicationRegistryInstaller.SchemaRow::id).toList());
        result.put("fullExpectedEntryIds",plan.expectedEntries().stream().map(ApplicationRegistryInstaller.EntryRow::id).toList());
        result.put("activeEntryIds",plan.requiredEntryIds());result.put("permittedInsertSchemaIds",plan.permittedInsertSchemaIds());result.put("permittedInsertEntryIds",plan.permittedInsertEntryIds());
        result.put("destinations",request.actions().contains("first-publication")?destinations():List.of());return result;
    }
}
