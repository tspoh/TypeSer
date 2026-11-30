package p.root;

import org.springframework.core.env.Environment;
import java.io.IOException;
import java.nio.file.Path;
import java.util.*;

/** Pure staged values only. No admission, database attestation, transport, activation or readiness. */
public final class SelectedRuntimeContext {
    /** Supplied identities are data to compare, not evidence of a real database/settings observation. */
    public record DataIdentity(ExistingDatabasePreflight.TargetIdentity target,String settingsSha256) {
        public DataIdentity { Objects.requireNonNull(target);Objects.requireNonNull(settingsSha256); }
    }
    public record Ingress(int rootPort,String bindAddress,boolean protectedOrigin) {}
    public record PortPlan(List<Integer> applicationBases,List<Integer> javaPorts) {
        public PortPlan { applicationBases=List.copyOf(applicationBases);javaPorts=List.copyOf(javaPorts); }
    }
    public record RunBinding(SelectedRuntimeScope.RunScope run,DataIdentity identity,Ingress ingress,PortPlan ports) {}

    private record SchemaValue(String id,int localNumber,String authOrigin) {
        static SchemaValue copy(EntitySchema row){return new SchemaValue(row.getId(),row.getLocalNumber(),row.getAuthOrigin());}
        EntitySchema detached(){var row=new EntitySchema();row.setId(id);row.setLocalNumber(localNumber);row.setAuthOrigin(authOrigin);return row;}
    }
    private record EntryValue(Integer id,Byte siteId,SchemaValue schema,Enums.RequestMode mode,Boolean deleted,UUID bundle,String origin) {
        static EntryValue copy(EntityRootEntryPoint row){return new EntryValue(row.getId(),row.getSiteId(),row.getSchema()==null?null:SchemaValue.copy(row.getSchema()),row.getRequestMode(),row.getDeleted(),row.getSecret(),row.getOrigin());}
        EntityRootEntryPoint detached(){var row=new EntityRootEntryPoint();row.setId(id);row.setSiteId(siteId);row.setSchema(schema==null?null:schema.detached());row.setRequestMode(mode);row.setDeleted(deleted);row.setSecret(bundle);row.setOrigin(origin);return row;}
        RouteIdentity route(){return new RouteIdentity(id,siteId,schema,mode,deleted,origin);}
    }
    private record RouteIdentity(Integer id,Byte siteId,SchemaValue schema,Enums.RequestMode mode,Boolean deleted,String origin) {}

    /** Full provided rows including deleted; copies every leaf before validation and never repairs a relation. */
    public static final class Observation {
        private final SelectedRuntimeScope.RegistrationSnapshot registrations;
        private final Set<String> namespaces;
        private final DataIdentity identity;
        public Observation(List<EntitySchema> schemas,List<EntityRootEntryPoint> entries,Set<String> namespaces,DataIdentity identity) {
            this(SelectedRuntimeScope.RegistrationSnapshot.copyOf(schemas,entries),namespaces,identity);
        }
        public Observation(SelectedRuntimeScope.RegistrationSnapshot registrations,Set<String> namespaces,DataIdentity identity) {
            this.registrations=Objects.requireNonNull(registrations);
            this.namespaces=Set.copyOf(namespaces);this.identity=Objects.requireNonNull(identity);
            var identities=new HashMap<String,SelectedRuntimeScope.SchemaRow>();
            for(var schema:registrations.schemas())if(schema.id()==null||identities.putIfAbsent(schema.id(),schema)!=null)throw new IllegalStateException("context_snapshot_schema_duplicate");
            for(var entry:registrations.entries())if(!Objects.equals(entry.schemaId(),entry.linkedSchema()==null?null:entry.linkedSchema().id())
                ||entry.schemaId()!=null&&entry.linkedSchema()==null||entry.linkedSchema()!=null&&!entry.linkedSchema().equals(identities.get(entry.schemaId())))throw new IllegalStateException("context_snapshot_schema_mismatch");
        }
        public SelectedRuntimeScope.RegistrationSnapshot registrations(){return registrations;}
    }

    public static final class RouteSnapshot {
        private final List<EntryValue> entries;
        private final Set<String> namespaces;
        private final PortPlan ports;
        private RouteSnapshot(List<EntityRootEntryPoint> entries,Set<String> namespaces,Ingress ingress) {
            this.entries=entries.stream().sorted(Comparator.comparingInt(EntityRootEntryPoint::getId)).map(EntryValue::copy).toList();this.namespaces=Set.copyOf(namespaces);
            var used=new HashSet<Integer>();used.add(ingress.rootPort());var bases=new TreeSet<Integer>();var javaPorts=new TreeSet<Integer>();
            for(var value:this.entries){var point=value.detached();point.validate();if(point.getId()!=0){if(!used.add(point.getId()))throw new IllegalStateException("context_port_collision");bases.add(point.getId());}
                for(var port:point.javaPorts()){if(!used.add(port))throw new IllegalStateException("context_port_collision");javaPorts.add(port);}}
            ports=new PortPlan(new ArrayList<>(bases),new ArrayList<>(javaPorts));
        }
        /** Every call returns independent domain values; mutations cannot reach this snapshot or its siblings. */
        public List<EntityRootEntryPoint> entryPoints(){return entries.stream().map(EntryValue::detached).toList();}
        public Set<String> providedNamespaces(){return namespaces;}
        public PortPlan ports(){return ports;}
        private List<RouteIdentity> routes(){return entries.stream().map(EntryValue::route).toList();}
    }

    private final RunBinding binding;
    private final RouteSnapshot snapshot;
    private final SelectedRuntimeScope.RegistrationSnapshot registrations;
    private SelectedRuntimeContext(RunBinding binding,RouteSnapshot snapshot,SelectedRuntimeScope.RegistrationSnapshot registrations){this.binding=binding;this.snapshot=snapshot;this.registrations=registrations;}
    public RunBinding binding(){return binding;}
    public RouteSnapshot snapshot(){return snapshot;}
    public SelectedRuntimeScope.RegistrationSnapshot registrations(){return registrations;}

    public static SelectedRuntimeContext bind(SelectedRuntimeScope selected,Environment environment,Ingress ingress,DataIdentity expected,Observation provided)throws IOException {
        var snapshot=project(selected,environment,ingress,expected,provided);
        return new SelectedRuntimeContext(new RunBinding(selected.request().run(),expected,ingress,snapshot.ports()),snapshot,provided.registrations);
    }

    /** A later request may share the run; this compares data and does not authorize that request. */
    public void requireSameRun(SelectedRuntimeScope request){request.assertCurrent();if(!binding.run().equals(request.request().run()))throw new IllegalStateException("context_run_changed");}

    public SelectedRuntimeContext refresh(SelectedRuntimeScope selected,Environment environment,Ingress ingress,Observation provided)throws IOException {
        requireSameRun(selected);if(!binding.ingress().equals(ingress))throw new IllegalStateException("context_ingress_changed");
        var next=project(selected,environment,ingress,binding.identity(),provided);
        if(!binding.ports().equals(next.ports())||!snapshot.routes().equals(next.routes()))throw new IllegalStateException("context_routes_changed");
        return new SelectedRuntimeContext(binding,next,provided.registrations);
    }

    private static RouteSnapshot project(SelectedRuntimeScope selected,Environment environment,Ingress ingress,DataIdentity expected,Observation provided)throws IOException {
        selected.assertCurrent();selected.requireEnvironment(environment);
        if(!selected.request().actions().equals(List.of("start")))throw new IllegalStateException("context_start_request_required");
        var plan=selected.registrationPlan();var declared=selected.request().run().database();
        if(declared==null||!declared.name().equals(plan.database())||!expected.target().database().equals(declared.name())||!expected.equals(provided.identity))throw new IllegalStateException("context_data_identity_mismatch");
        if(ingress.protectedOrigin()||ingress.rootPort()<1||ingress.rootPort()>65535)throw new IllegalStateException("context_ingress_invalid");
        if (selected.source().registry().select(environment).port() != ingress.rootPort())
            throw new IllegalStateException("context_root_port_mismatch");
        var points=selected.activeEntryPoints(environment,provided.registrations);
        if(!provided.namespaces.containsAll(plan.requiredSchemaIds()))throw new IllegalStateException("context_namespace_missing");
        for(var point:points){point.validate();if(point.getSchema()!=null)point.getSchema().authenticationOrigin();}EntryPointRouting.validateOrigins(points);
        var snapshot=new RouteSnapshot(points,provided.namespaces,ingress);selected.assertCurrent();return snapshot;
    }
}
