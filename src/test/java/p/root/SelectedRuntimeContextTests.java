package p.root;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.mock.env.MockEnvironment;
import java.nio.file.*;
import java.security.MessageDigest;
import java.util.*;
import static org.assertj.core.api.Assertions.*;

/** Synthetic rows/identities/namespaces and actual B1/routing owners; no DB, admission or runtime. */
class SelectedRuntimeContextTests {
    @TempDir Path temporary;
    private final class Fixture {
        final Path root;
        final List<String> configs;
        final MockEnvironment environment=new MockEnvironment();
        final List<EntitySchema> schemas=new ArrayList<>();
        final List<EntityRootEntryPoint> entries=new ArrayList<>();
        final Set<String> namespaces=new HashSet<>();
        final String database;
        final SelectedRuntimeContext.DataIdentity identity;
        Fixture(String choice)throws Exception{
            this(choice,"typeser_dev");
        }
        Fixture(String choice,String database)throws Exception{
            this.database=database;identity=new SelectedRuntimeContext.DataIdentity(new ExistingDatabasePreflight.TargetIdentity(database,"unverified-oid","unverified-system"),"provided-settings-data");
            configs=choice.equals("both")?List.of("demo_typeser","empty_template"):List.of(choice);root=temporary.resolve("case-"+UUID.randomUUID());Files.createDirectory(root);Files.writeString(root.resolve("pom.xml"),"<project/>");
            Files.createDirectories(root.resolve("common-resources"));
            Files.copy(Path.of(System.getProperty("typeser.project-root")).resolve("common-resources/typeser-demo-apps.json"),root.resolve("common-resources/typeser-demo-apps.json"));environment.setActiveProfiles("dev");reloadRows();
        }
        ApplicationRegistry registry()throws Exception{return ApplicationRegistry.parse(Files.readString(root.resolve("common-resources/typeser-demo-apps.json")));}
        void reloadRows()throws Exception{
            schemas.clear();entries.clear();namespaces.clear();var registry=registry();var input=ApplicationRegistryInstaller.input(registry,registry.select(environment));
            for(var row:input.expectedSchemas()){var schema=new EntitySchema();schema.setId(row.id());schema.setLocalNumber(row.localNumber());schema.setAuthOrigin(row.authOrigin());schemas.add(schema);namespaces.add(row.id());}
            for(var row:input.expectedEntries()){var point=new EntityRootEntryPoint();point.setId(row.id());point.setSiteId((byte)row.siteId());point.setDeleted(false);point.setOrigin(row.origin());
                if(row.schema()!=null)point.setSchema(schemas.stream().filter(schema->schema.getId().equals(row.schema())).findFirst().orElseThrow());if(row.requestMode()!=null)point.setRequestMode(Enums.RequestMode.valueOf(row.requestMode()));entries.add(point);}
        }
        SelectedRuntimeScope scope()throws Exception{return scope(configs,"start","11111111-1111-4111-8111-111111111111","22222222-2222-4222-8222-222222222222");}
        SelectedRuntimeScope scope(List<String> selected,String action,String runId,String requestId)throws Exception{
            var registry=registry();var apps=registry.applications().entrySet().stream().filter(entry->selected.contains(entry.getValue().schema())).map(Map.Entry::getKey).sorted().toList();
            var scope=new LinkedHashMap<String,Object>();scope.put("format",1);scope.put("root",root.toString());scope.put("environment","dev");scope.put("registrySha256",digest(Files.readAllBytes(root.resolve("common-resources/typeser-demo-apps.json"))));scope.put("configurations",selected);scope.put("applications",apps);scope.put("scopeId",digest(scope));
            var target=new LinkedHashMap<String,Object>();target.put("host","localhost");target.put("port",5432);target.put("name",database);var run=new LinkedHashMap<String,Object>();run.put("format",1);run.put("kind","selected-runtime-scope");run.put("runId",runId);run.put("scope",scope);run.put("database",target);run.put("runScopeId",digest(run));
            var identity=new LinkedHashMap<String,Object>();identity.put("format",1);identity.put("kind","selected-runtime-action");identity.put("requestId",requestId);identity.put("runScopeId",run.get("runScopeId"));identity.put("actions",List.of(action));
            var wire=new LinkedHashMap<String,Object>();wire.put("format",1);wire.put("kind","selected-runtime-action");wire.put("requestId",requestId);wire.put("run",run);wire.put("actions",List.of(action));wire.put("actionId",digest(identity));return SelectedRuntimeScope.read(root,runId,new ObjectMapper().writeValueAsString(wire));
        }
        SelectedRuntimeContext.Ingress ingress()throws Exception{return new SelectedRuntimeContext.Ingress(registry().select(environment).port(),"127.0.0.1",false);}
        SelectedRuntimeContext.Observation observation(){return new SelectedRuntimeContext.Observation(schemas,entries,namespaces,identity);}
        SelectedRuntimeContext bind()throws Exception{return SelectedRuntimeContext.bind(scope(),environment,ingress(),identity,observation());}
        void mutateRegistry(java.util.function.Consumer<ObjectNode> change)throws Exception{var tree=(ObjectNode)new ObjectMapper().readTree(Files.readString(root.resolve("common-resources/typeser-demo-apps.json")));change.accept(tree);Files.writeString(root.resolve("common-resources/typeser-demo-apps.json"),tree.toString());}
    }
    private String digest(Object value)throws Exception{return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(value instanceof byte[] bytes?bytes:new ObjectMapper().writeValueAsBytes(value)));}
    private EntitySchema copySchema(EntitySchema source){var copy=new EntitySchema();copy.setId(source.getId());copy.setLocalNumber(source.getLocalNumber());copy.setAuthOrigin(source.getAuthOrigin());return copy;}

    @ParameterizedTest @ValueSource(strings={"empty_template","demo_typeser","both"})
    void explicitDatabaseNameBindsOnlyMatchingProvidedIdentity(String choice)throws Exception{
        for(var database:List.of("typeser","custom_name")){
            var f=new Fixture(choice,database);var before=Files.readAllBytes(f.root.resolve("common-resources/typeser-demo-apps.json"));var context=f.bind();
            assertThat(context.binding().run().database().name()).isEqualTo(database);assertThat(context.binding().identity().target().database()).isEqualTo(database);assertThat(f.scope().registrationPlan().database()).isEqualTo(database);
            assertThat(ApplicationRegistryInstaller.input(f.registry(),f.registry().select(f.environment)).database()).isEqualTo("typeser");
            var wrong=new SelectedRuntimeContext.DataIdentity(new ExistingDatabasePreflight.TargetIdentity("typeser_dev","unverified-oid","unverified-system"),f.identity.settingsSha256());
            var observation=new SelectedRuntimeContext.Observation(f.schemas,f.entries,f.namespaces,wrong);
            assertThatThrownBy(()->SelectedRuntimeContext.bind(f.scope(),f.environment,f.ingress(),f.identity,observation)).hasMessage("context_data_identity_mismatch");
            assertThatThrownBy(()->SelectedRuntimeContext.bind(f.scope(),f.environment,f.ingress(),wrong,observation)).hasMessage("context_data_identity_mismatch");
            assertThat(Files.readAllBytes(f.root.resolve("common-resources/typeser-demo-apps.json"))).isEqualTo(before);assertThat(Files.exists(f.root.resolve("secrets"))).isFalse();
        }
    }

    @ParameterizedTest @ValueSource(strings={"empty_template","demo_typeser","both"})
    void fullDataProducesRootAndOnlySelectedRoutesUsingActualTypedOwners(String choice)throws Exception{
        var f=new Fixture(choice);var scope=f.scope();var context=f.bind();var entries=context.snapshot().entryPoints();
        assertThat(entries).extracting(EntityRootEntryPoint::getId).containsExactlyElementsOf(scope.registrationPlan().requiredEntryIds());assertThat(entries).hasSize(choice.equals("empty_template")?4:choice.equals("demo_typeser")?7:10);
        assertThat(entries.stream().filter(point->point.getSchema()!=null).map(point->point.getSchema().getId()).distinct()).containsExactlyInAnyOrderElementsOf(f.configs);
        assertThat(context.binding().run()).isEqualTo(scope.request().run());assertThat(context.snapshot().ports()).isEqualTo(context.binding().ports());assertThat(context.snapshot().ports().javaPorts()).containsExactlyElementsOf(entries.stream().flatMap(point->point.javaPorts().stream()).sorted().toList());
        assertThat(EntryPointRouting.resolve(entries,false,context.binding().ingress().rootPort(),null,context.binding().ingress().rootPort()).getId()).isZero();
        for(var entry:entries)if(entry.getId()!=0)for(var port:entry.javaPorts()){assertThat(EntryPointRouting.resolve(entries,false,port,null,context.binding().ingress().rootPort()).getId()).isEqualTo(entry.getId());assertThat(entry.acceptsAuthenticationOrigin("http://localhost:"+port)).isEqualTo(entry.getRequestMode()!=Enums.RequestMode.auth);}
        assertThat(Files.exists(f.root.resolve("secrets"))).isFalse();
    }
    @Test void inputListsEntitiesNestedSchemasAndNamespaceSetsAreNotAliases()throws Exception{
        var f=new Fixture("empty_template");var scope=f.scope();var observation=f.observation();var originalSecret=UUID.randomUUID();
        f.schemas.getFirst().setId("mutated");f.schemas.getFirst().setLocalNumber(9);f.schemas.getFirst().setAuthOrigin("https://changed.example");f.entries.get(1).setSecret(originalSecret);f.entries.get(1).setDeleted(true);f.entries.get(1).setOrigin("https://changed.example");f.schemas.clear();f.entries.clear();f.namespaces.clear();
        var context=SelectedRuntimeContext.bind(scope,f.environment,f.ingress(),f.identity,observation);assertThat(context.snapshot().entryPoints()).extracting(EntityRootEntryPoint::getId).containsExactly(0,15200,15210,15220);assertThat(context.snapshot().entryPoints()).allMatch(row->Boolean.FALSE.equals(row.getDeleted()));assertThat(context.snapshot().entryPoints()).extracting(EntityRootEntryPoint::getSecret).containsOnlyNulls();assertThat(context.snapshot().providedNamespaces()).containsExactlyInAnyOrder("empty_template","demo_typeser");
    }
    @Test void everyOutputViewIsDetachedAndPublicListsDoNotExposeState()throws Exception{
        var f=new Fixture("both");var context=f.bind();var first=context.snapshot().entryPoints();var second=context.snapshot().entryPoints();var entry=first.stream().filter(row->row.getSchema()!=null).findFirst().orElseThrow();var id=entry.getId();
        entry.setId(20000);entry.setOrigin("https://changed.example");entry.setDeleted(true);entry.setSecret(UUID.randomUUID());entry.getSchema().setAuthOrigin("https://changed.example");entry.getSchema().setLocalNumber(9);
        var retained=second.stream().filter(row->row.getId().equals(id)).findFirst().orElseThrow();assertThat(retained.getOrigin()).isNull();assertThat(retained.getDeleted()).isFalse();assertThat(retained.getSecret()).isNull();assertThat(context.snapshot().entryPoints()).extracting(EntityRootEntryPoint::getId).doesNotContain(20000);
        assertThatThrownBy(first::clear).isInstanceOf(UnsupportedOperationException.class);assertThatThrownBy(()->context.snapshot().providedNamespaces().clear()).isInstanceOf(UnsupportedOperationException.class);assertThatThrownBy(()->context.binding().ports().javaPorts().clear()).isInstanceOf(UnsupportedOperationException.class);assertThatThrownBy(()->context.binding().run().scope().configurations().clear()).isInstanceOf(UnsupportedOperationException.class);
    }
    @ParameterizedTest @ValueSource(strings={"id","localNumber","authOrigin"})
    void embeddedSchemaMustMatchFullSchemaLeafValuesWithoutSubstitution(String field)throws Exception{
        var f=new Fixture("empty_template");var entry=f.entries.stream().filter(row->row.getSchema()!=null).findFirst().orElseThrow();var wrong=copySchema(entry.getSchema());
        if(field.equals("id"))wrong.setId("missing");if(field.equals("localNumber"))wrong.setLocalNumber(9);if(field.equals("authOrigin"))wrong.setAuthOrigin("https://changed.example");entry.setSchema(wrong);
        assertThatThrownBy(f::observation).hasMessage("context_snapshot_schema_mismatch");
    }
    @Test void valueEqualEmbeddedSchemaMayBeADifferentObjectButCannotBecomeAnAlias()throws Exception{
        var f=new Fixture("empty_template");var entry=f.entries.stream().filter(row->row.getSchema()!=null).findFirst().orElseThrow();var copy=copySchema(entry.getSchema());entry.setSchema(copy);var observation=f.observation();copy.setLocalNumber(9);
        var context=SelectedRuntimeContext.bind(f.scope(),f.environment,f.ingress(),f.identity,observation);assertThat(context.snapshot().entryPoints().stream().filter(row->row.getSchema()!=null).map(row->row.getSchema().getLocalNumber()).distinct()).containsExactly(2);
    }
    @ParameterizedTest @ValueSource(strings={"empty_template","demo_typeser","both"})
    void unselectedMayExistOrBeMissingButSelectedMustBePresent(String choice)throws Exception{
        var f=new Fixture(choice);f.schemas.removeIf(row->!f.configs.contains(row.getId()));f.entries.removeIf(row->row.getSchema()!=null&&!f.configs.contains(row.getSchema().getId()));f.namespaces.retainAll(f.configs);assertThat(f.bind().snapshot().entryPoints()).hasSize(choice.equals("empty_template")?4:choice.equals("demo_typeser")?7:10);
        var missing=f.configs.getFirst();f.schemas.removeIf(row->row.getId().equals(missing));f.entries.removeIf(row->row.getSchema()!=null&&row.getSchema().getId().equals(missing));assertThatThrownBy(f::bind).hasMessage("selected_registration_missing");
    }
    @ParameterizedTest @ValueSource(strings={"empty_template","demo_typeser","both"})
    void metadataPresenceIsInsufficientWithoutProvidedSelectedNamespaces(String choice)throws Exception{
        var f=new Fixture(choice);f.namespaces.remove(f.configs.getFirst());assertThatThrownBy(f::bind).hasMessage("context_namespace_missing");
    }
    @ParameterizedTest @ValueSource(strings={"schema","entry","deleted"})
    void unselectedMismatchAndDeclaredDeletedStillRefuseFullData(String kind)throws Exception{
        var f=new Fixture("empty_template");if(kind.equals("schema"))f.schemas.stream().filter(row->row.getId().equals("demo_typeser")).findFirst().orElseThrow().setLocalNumber(9);
        else{var entry=f.entries.stream().filter(row->row.getSchema()!=null&&row.getSchema().getId().equals("demo_typeser")).findFirst().orElseThrow();if(kind.equals("entry"))entry.setOrigin("https://changed.example");else entry.setDeleted(true);}
        assertThatThrownBy(f::bind).isInstanceOf(IllegalStateException.class);
    }
    @Test void unknownActiveRefusesWhileUndeclaredDeletedTombstoneKeepsItsMeaning()throws Exception{
        var f=new Fixture("empty_template");var unknown=new EntityRootEntryPoint();unknown.setId(20000);unknown.setSiteId((byte)2);unknown.setSchema(f.schemas.getFirst());unknown.setRequestMode(Enums.RequestMode.corp);unknown.setDeleted(false);f.entries.add(unknown);assertThatThrownBy(f::bind).hasMessage("entry_registration_mismatch");unknown.setDeleted(true);assertThat(f.bind().snapshot().entryPoints()).hasSize(4);
    }
    @Test void rootIsRequiredAndDuplicateFullSchemaIdentityIsRejected()throws Exception{
        var f=new Fixture("empty_template");f.entries.removeIf(row->row.getId()==0);assertThatThrownBy(f::bind).hasMessage("selected_registration_missing");f.reloadRows();f.schemas.add(copySchema(f.schemas.getFirst()));assertThatThrownBy(f::observation).hasMessage("context_snapshot_schema_duplicate");
    }
    @ParameterizedTest @ValueSource(strings={"check","settings","build","bootstrap","first-publication"})
    void dataFactoryRequiresStartAndNeverTreatsBootstrapAsActivePresence(String action)throws Exception{
        var f=new Fixture("empty_template");var request=f.scope(f.configs,action,"11111111-1111-4111-8111-111111111111","22222222-2222-4222-8222-222222222222");assertThatThrownBy(()->SelectedRuntimeContext.bind(request,f.environment,f.ingress(),f.identity,f.observation())).hasMessage("context_start_request_required");
    }
    @Test void newBundleUuidCreatesANewSnapshotWithTheSameBindingAndOldImageUnchanged()throws Exception{
        var f=new Fixture("both");var scope=f.scope();var original=f.bind();var point=f.entries.stream().filter(row->row.getId()==15220).findFirst().orElseThrow();var uid=UUID.randomUUID();point.setSecret(uid);var next=original.refresh(scope,f.environment,f.ingress(),f.observation());
        assertThat(next.binding()).isSameAs(original.binding());assertThat(next.snapshot()).isNotSameAs(original.snapshot());assertThat(original.snapshot().entryPoints()).extracting(EntityRootEntryPoint::getSecret).containsOnlyNulls();assertThat(next.snapshot().entryPoints().stream().filter(row->row.getId()==15220).findFirst().orElseThrow().getSecret()).isEqualTo(uid);
        point.setSecret(UUID.randomUUID());assertThat(next.snapshot().entryPoints().stream().filter(row->row.getId()==15220).findFirst().orElseThrow().getSecret()).isEqualTo(uid);
    }
    @ParameterizedTest @ValueSource(strings={"selectedSet","runId"})
    void anotherRunOrSelectedSetCannotReplaceBinding(String kind)throws Exception{
        var f=new Fixture("empty_template");var context=f.bind();var changed=f.scope(kind.equals("selectedSet")?List.of("demo_typeser"):f.configs,"start",kind.equals("runId")?"33333333-3333-4333-8333-333333333333":"11111111-1111-4111-8111-111111111111","22222222-2222-4222-8222-222222222222");assertThatThrownBy(()->context.refresh(changed,f.environment,f.ingress(),f.observation())).hasMessage("context_run_changed");
    }
    @Test void laterFirstPublicationRequestCanCompareTheSameRunButCannotRescopeOrAuthorizeIt()throws Exception{
        var f=new Fixture("demo_typeser");var context=f.bind();var later=f.scope(f.configs,"first-publication","11111111-1111-4111-8111-111111111111","33333333-3333-4333-8333-333333333333");context.requireSameRun(later);assertThatThrownBy(()->context.refresh(later,f.environment,f.ingress(),f.observation())).hasMessage("context_start_request_required");
    }
    @ParameterizedTest @ValueSource(strings={"rootPort","address","mode"})
    void ingressChangesRequireANewRun(String field)throws Exception{
        var f=new Fixture("empty_template");var context=f.bind();var ingress=f.ingress();var changed=new SelectedRuntimeContext.Ingress(field.equals("rootPort")?ingress.rootPort()+1:ingress.rootPort(),field.equals("address")?"::1":ingress.bindAddress(),field.equals("mode"));assertThatThrownBy(()->context.refresh(f.scope(),f.environment,changed,f.observation())).hasMessage("context_ingress_changed");
    }
    @Test void rootRegistryPortAndActualTypedJavaPortCollisionRemainDistinctRefusals()throws Exception{
        var f=new Fixture("empty_template");var wrong=new SelectedRuntimeContext.Ingress(15003,"127.0.0.1",false);assertThatThrownBy(()->SelectedRuntimeContext.bind(f.scope(),f.environment,wrong,f.identity,f.observation())).hasMessage("context_root_port_mismatch");
        f.mutateRegistry(tree->((ObjectNode)tree.at("/environments/dev")).put("authoringPort",15201));assertThatThrownBy(f::bind).hasMessage("Duplicate port 15201: dev authoring ROOT / empty_template.dba/dev");
    }
    @ParameterizedTest @ValueSource(strings={"database","oid","system","settings"})
    void providedIdentityChangesAreDataMismatchesNotDatabaseAttestations(String field)throws Exception{
        var f=new Fixture("empty_template");var context=f.bind();var target=f.identity.target();var different=new SelectedRuntimeContext.DataIdentity(new ExistingDatabasePreflight.TargetIdentity(field.equals("database")?"other_dev":target.database(),field.equals("oid")?"other":target.databaseOid(),field.equals("system")?"other":target.systemIdentifier()),field.equals("settings")?"other":f.identity.settingsSha256());
        var observation=new SelectedRuntimeContext.Observation(f.schemas,f.entries,f.namespaces,different);assertThatThrownBy(()->context.refresh(f.scope(),f.environment,f.ingress(),observation)).hasMessage("context_data_identity_mismatch");
    }
    @Test void scopeGuardPropagatesWithoutTheP004CatchAndSnapshotIsRetained()throws Exception{
        var f=new Fixture("empty_template");var scope=f.scope();var context=f.bind();Files.writeString(f.root.resolve("common-resources/typeser-demo-apps.json"),Files.readString(f.root.resolve("common-resources/typeser-demo-apps.json"))+"\n");assertThatThrownBy(()->context.refresh(scope,f.environment,new SelectedRuntimeContext.Ingress(15002,"127.0.0.1",false),f.observation())).hasMessage("runtime_scope_drift");assertThat(context.snapshot().entryPoints()).hasSize(4);
    }
    @Test void missingPhysicalRootRefusesInsteadOfSearchingAParentOrAnotherCheckout()throws Exception{
        var f=new Fixture("empty_template");var scope=f.scope();var context=f.bind();Files.move(f.root.resolve("pom.xml"),f.root.resolve("pom.unavailable"));assertThatThrownBy(()->context.refresh(scope,f.environment,new SelectedRuntimeContext.Ingress(15002,"127.0.0.1",false),f.observation())).hasMessage("Invalid TypeSer project root");assertThat(context.snapshot().entryPoints()).hasSize(4);
    }
    @Test void anotherPhysicalRootCannotReplaceTheExistingRunBinding()throws Exception{
        var first=new Fixture("empty_template");var context=first.bind();var other=new Fixture("empty_template");assertThatThrownBy(()->context.refresh(other.scope(),other.environment,other.ingress(),other.observation())).hasMessage("context_run_changed");
    }
    @ParameterizedTest @ValueSource(strings={"qa","default","mixed"})
    void wrongOrMixedProfilesDoNotFallBackToDirect(String profile)throws Exception{
        var f=new Fixture("empty_template");
        // Mixed means two actual registry profiles; unrelated extra profiles retain the B1 contract.
        if(profile.equals("mixed"))f.mutateRegistry(tree->{var other=((ObjectNode)tree.get("environments")).putObject("other");other.put("database","other_dev");other.put("authoringProfile","qa");other.put("authoringPort",16002);other.putNull("runtimeProfile");other.putNull("runtimePort");other.putNull("rootOrigin");});
        var scope=f.scope();if(profile.equals("mixed"))f.environment.setActiveProfiles("dev","qa");else f.environment.setActiveProfiles(profile);assertThatThrownBy(()->SelectedRuntimeContext.bind(scope,f.environment,new SelectedRuntimeContext.Ingress(15002,"127.0.0.1",false),f.identity,f.observation())).isInstanceOf(IllegalStateException.class);
    }
    @Test void firstPublicationNamesAndLastLauncherStateAreNotStartupInputs()throws Exception{
        var f=new Fixture("empty_template");f.mutateRegistry(tree->{var apps=(ObjectNode)tree.get("applications");apps.set("empty.portal",apps.remove("empty_template.app"));});f.reloadRows();Files.createDirectories(f.root.resolve(".local/launcher"));var saved=f.root.resolve(".local/launcher/last-selection.json");Files.writeString(saved,"invalid SYNTHETIC-SECRET");assertThat(f.bind().snapshot().entryPoints()).hasSize(4);assertThat(Files.readString(saved)).isEqualTo("invalid SYNTHETIC-SECRET");
    }
    @Test void legacyNullableDeletedLeavesRemainDataWithoutRoutes()throws Exception{
        var f=new Fixture("empty_template");var tombstone=new EntityRootEntryPoint();tombstone.setId(20000);tombstone.setDeleted(true);f.entries.add(tombstone);
        assertThat(f.scope().validateExisting(f.schemas,f.entries).ready()).isTrue();var observation=f.observation();var context=f.bind();
        assertThat(context.snapshot().entryPoints()).hasSize(4);var raw=context.registrations().entries().getLast();assertThat(raw.id()).isEqualTo(20000);assertThat(raw.deleted()).isTrue();
        assertThat(raw.siteId()).isNull();assertThat(raw.modeText()).isNull();assertThat(raw.origin()).isNull();assertThat(raw.schemaId()).isNull();assertThat(raw.linkedSchema()).isNull();
        tombstone.setDeleted(false);f.entries.clear();assertThat(observation.registrations().entries().getLast()).isEqualTo(raw);assertThat(context.registrations().entries()).hasSize(11);
    }
    @Test void rawTombstonesAndLatestFullSnapshotSurviveUuidOnlyRefresh()throws Exception{
        var f=new Fixture("empty_template");var initial=SelectedRuntimeScope.RegistrationSnapshot.copyOf(f.schemas,f.entries);var entries=new ArrayList<>(initial.entries());
        var tombstone=new SelectedRuntimeScope.EntryRow(20000,(short)128,null,"legacy-mode",true,null,null,null);entries.add(tombstone);
        var provided=new SelectedRuntimeContext.Observation(new SelectedRuntimeScope.RegistrationSnapshot(initial.schemas(),entries),f.namespaces,f.identity);entries.clear();
        var scope=f.scope();var first=SelectedRuntimeContext.bind(scope,f.environment,f.ingress(),f.identity,provided);assertThat(first.snapshot().entryPoints()).hasSize(4);assertThat(first.registrations().entries().getLast()).isEqualTo(tombstone);
        var nextEntries=new ArrayList<>(first.registrations().entries());var bundle=UUID.randomUUID();
        for(int i=0;i<nextEntries.size();i++){var row=nextEntries.get(i);if(row.id()==15220)nextEntries.set(i,new SelectedRuntimeScope.EntryRow(row.id(),row.siteId(),row.schemaId(),row.modeText(),row.deleted(),bundle,row.origin(),row.linkedSchema()));}
        nextEntries.set(nextEntries.size()-1,new SelectedRuntimeScope.EntryRow(20000,(short)128,null,"older-mode",true,UUID.randomUUID(),"",null));
        var next=first.refresh(scope,f.environment,f.ingress(),new SelectedRuntimeContext.Observation(new SelectedRuntimeScope.RegistrationSnapshot(initial.schemas(),nextEntries),f.namespaces,f.identity));
        assertThat(next.binding()).isSameAs(first.binding());assertThat(next.registrations().entries().getLast().modeText()).isEqualTo("older-mode");assertThat(first.registrations().entries().getLast()).isEqualTo(tombstone);
        assertThat(next.snapshot().entryPoints().stream().filter(row->row.getId()==15220).findFirst().orElseThrow().getSecret()).isEqualTo(bundle);assertThat(first.snapshot().entryPoints()).extracting(EntityRootEntryPoint::getSecret).containsOnlyNulls();
        assertThatThrownBy(()->next.registrations().entries().clear()).isInstanceOf(UnsupportedOperationException.class);assertThatThrownBy(()->next.registrations().schemas().clear()).isInstanceOf(UnsupportedOperationException.class);
    }
    @Test void aRetainsItsStricterRelationEqualityForDeletedLegacyAndRawRows()throws Exception{
        var f=new Fixture("empty_template");var linked=copySchema(f.schemas.getFirst());linked.setLocalNumber(9);var deleted=new EntityRootEntryPoint();deleted.setId(20000);deleted.setDeleted(true);deleted.setSchema(linked);f.entries.add(deleted);
        assertThat(f.scope().validateExisting(f.schemas,f.entries).ready()).isTrue();var raw=SelectedRuntimeScope.RegistrationSnapshot.copyOf(f.schemas,f.entries);assertThat(f.scope().validateExisting(raw).ready()).isTrue();
        assertThatThrownBy(f::observation).hasMessage("context_snapshot_schema_mismatch");assertThatThrownBy(()->new SelectedRuntimeContext.Observation(raw,f.namespaces,f.identity)).hasMessage("context_snapshot_schema_mismatch");
        var clean=SelectedRuntimeScope.RegistrationSnapshot.copyOf(f.schemas,f.entries.subList(0,f.entries.size()-1));
        for(var extra:List.of(new SelectedRuntimeScope.EntryRow(20000,null,"missing",null,true,null,null,clean.schemas().getFirst()),new SelectedRuntimeScope.EntryRow(20000,null,"missing",null,true,null,null,null),new SelectedRuntimeScope.EntryRow(20000,null,null,null,true,null,null,clean.schemas().getFirst()))){
            var rows=new ArrayList<>(clean.entries());rows.add(extra);var snapshot=new SelectedRuntimeScope.RegistrationSnapshot(clean.schemas(),rows);assertThat(f.scope().validateExisting(snapshot).ready()).isTrue();
            assertThatThrownBy(()->new SelectedRuntimeContext.Observation(snapshot,f.namespaces,f.identity)).hasMessage("context_snapshot_schema_mismatch");
        }
    }
    @Test void rawCarrierDoesNotCreateAnEnumOrByteForAnActiveInvalidRow()throws Exception{
        var f=new Fixture("empty_template");var source=SelectedRuntimeScope.RegistrationSnapshot.copyOf(f.schemas,f.entries);var rows=new ArrayList<>(source.entries());
        rows.add(new SelectedRuntimeScope.EntryRow(20000,(short)128,null,"old-mode",false,null,null,null));var observation=new SelectedRuntimeContext.Observation(new SelectedRuntimeScope.RegistrationSnapshot(source.schemas(),rows),f.namespaces,f.identity);
        assertThat(observation.registrations().entries().getLast().siteId()).isEqualTo((short)128);
        assertThatThrownBy(()->SelectedRuntimeContext.bind(f.scope(),f.environment,f.ingress(),f.identity,observation)).hasMessage("entry_registration_mismatch");
    }
    @Test void valueOwnerHasNoStaticFieldsReadinessAdmissionOrConnectionApis()throws Exception{
        for(var type:List.of(SelectedRuntimeContext.class,SelectedRuntimeContext.Observation.class,SelectedRuntimeContext.RouteSnapshot.class,SelectedRuntimeContext.RunBinding.class,SelectedRuntimeContext.DataIdentity.class,SelectedRuntimeContext.PortPlan.class))assertThat(Arrays.stream(type.getDeclaredFields()).anyMatch(field->java.lang.reflect.Modifier.isStatic(field.getModifiers()))).isFalse();
        assertThat(Arrays.stream(SelectedRuntimeContext.class.getDeclaredMethods()).map(java.lang.reflect.Method::getName)).doesNotContain("ready","admit","bootstrap","getConnection");var f=new Fixture("empty_template");assertThat(f.bind().binding().identity().target().databaseOid()).isEqualTo("unverified-oid");assertThat(Files.exists(f.root.resolve("secrets"))).isFalse();
    }
}
