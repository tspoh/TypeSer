package p.root;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.mock.env.MockEnvironment;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.util.*;
import static org.assertj.core.api.Assertions.*;

/** Standalone protocol/registration fixtures. Never construct Spring, a DataSource or a JDBC connection. */
public class SelectedRuntimeScopeTests {
    @TempDir Path root;

    private void fixture() throws Exception {
        Files.writeString(root.resolve("pom.xml"),"<project/>");
        Files.createDirectories(root.resolve("common-resources"));
        Files.copy(Path.of(System.getProperty("typeser.project-root")).resolve("common-resources/typeser-demo-apps.json"),root.resolve("common-resources/typeser-demo-apps.json"));
    }
    private String runId(){return "11111111-1111-4111-8111-111111111111";}
    private ApplicationRegistry registry() throws Exception {return ApplicationRegistry.parse(Files.readString(root.resolve("common-resources/typeser-demo-apps.json")));}
    private String sha(Object value) throws Exception {
        var bytes=value instanceof byte[] b?b:new ObjectMapper().writeValueAsBytes(value);
        return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
    }
    private ObjectNode request(List<String> selected,List<String> actions) throws Exception {
        return request(selected,actions,null);
    }
    private ObjectNode request(List<String> selected,List<String> actions,String database) throws Exception {
        var registry=registry();var configs=selected.stream().sorted().toList();
        var apps=registry.applications().entrySet().stream().filter(entry->configs.contains(entry.getValue().schema())).map(Map.Entry::getKey).sorted().toList();
        var scope=new LinkedHashMap<String,Object>();scope.put("format",1);scope.put("root",root.toString());scope.put("environment","dev");
        scope.put("registrySha256",new ApplicationCatalog(root).digest());scope.put("configurations",configs);scope.put("applications",apps);scope.put("scopeId",sha(scope));
        var run=new LinkedHashMap<String,Object>();run.put("format",1);run.put("kind","selected-runtime-scope");run.put("runId",runId());run.put("scope",scope);
        if(database==null)run.put("database",null);else{var endpoint=new LinkedHashMap<String,Object>();endpoint.put("host","localhost");endpoint.put("port",5432);endpoint.put("name",database);run.put("database",endpoint);}run.put("runScopeId",sha(run));
        var action=new LinkedHashMap<String,Object>();action.put("format",1);action.put("kind","selected-runtime-action");action.put("requestId","22222222-2222-4222-8222-222222222222");action.put("runScopeId",run.get("runScopeId"));action.put("actions",actions);
        var wire=new LinkedHashMap<String,Object>();wire.put("format",1);wire.put("kind","selected-runtime-action");wire.put("requestId",action.get("requestId"));wire.put("run",run);wire.put("actions",actions);wire.put("actionId",sha(action));
        return new ObjectMapper().valueToTree(wire);
    }
    private SelectedRuntimeScope read(ObjectNode wire){return SelectedRuntimeScope.read(root,runId(),wire.toString());}
    @Test void changingTheOptionalCatalogRequiresANewRunEvenForTheBundledSource() throws Exception {
        fixture();
        var wire = request(List.of("empty_template"), List.of("bootstrap"));
        var scope = read(wire);
        var indexPath = "common-resources/typeser-apps.json";
        var index = root.resolve(indexPath);
        Files.writeString(index, "{\"include\":[]}");
        assertThatThrownBy(scope::assertCurrent).hasMessage("runtime_scope_drift");
        assertThatThrownBy(() -> read(wire)).hasMessage("runtime_scope_mismatch");
        var bundledPath = "common-resources/typeser-demo-apps.json";
        var manifestHashes = indexPath + "\n" + sha(Files.readAllBytes(index)) + "\n"
                + bundledPath + "\n" + sha(Files.readAllBytes(root.resolve(bundledPath))) + "\n";
        assertThat(new ApplicationCatalog(root).digest()).isEqualTo(sha(manifestHashes.getBytes(StandardCharsets.UTF_8)));
        var withIndex = read(request(List.of("empty_template"), List.of("bootstrap")));
        Files.writeString(index, "{\"include\":[]}\n");
        assertThatThrownBy(withIndex::assertCurrent).hasMessage("runtime_scope_drift");
    }
    private List<EntitySchema> schemas() throws Exception {
        var result=new ArrayList<EntitySchema>();for(var entry:registry().schemas().entrySet()){
            var row=new EntitySchema();row.setId(entry.getKey());row.setLocalNumber(entry.getValue().localNumber());row.setAuthOrigin(entry.getValue().targets().get("dev").authOrigin());result.add(row);
        }return result;
    }
    private List<EntityRootEntryPoint> entries() throws Exception {
        var registry=registry();var selection=new ApplicationRegistry.Selection("dev","dev",registry.environments().get("dev"),true);
        var schemas=schemas();var result=new ArrayList<EntityRootEntryPoint>();
        for(var row:ApplicationRegistryInstaller.input(registry,selection).expectedEntries()){
            var point=new EntityRootEntryPoint();point.setId(row.id());point.setSiteId((byte)row.siteId());point.setDeleted(false);point.setOrigin(row.origin());
            if(row.schema()!=null)point.setSchema(schemas.stream().filter(schema->schema.getId().equals(row.schema())).findFirst().orElseThrow());
            if(row.requestMode()!=null)point.setRequestMode(Enums.RequestMode.valueOf(row.requestMode()));result.add(point);
        }return result;
    }
    private MockEnvironment dev(){var result=new MockEnvironment();result.setActiveProfiles("dev");return result;}

    @Test void explicitSelectedDatabaseKeepsFullExpectedAndScopedRequiredSets() throws Exception {
        fixture();var before=Files.readAllBytes(root.resolve("common-resources/typeser-demo-apps.json"));var registry=registry();var direct=ApplicationRegistryInstaller.input(registry,registry.select(dev()));
        assertThat(direct.database()).isEqualTo("typeser");
        for(var database:List.of("typeser","custom_name"))for(var configs:List.of(List.of("empty_template"),List.of("demo_typeser"),List.of("empty_template","demo_typeser")))for(var action:List.of("check","bootstrap","start")){
            var scope=read(request(configs,List.of(action),database));var plan=scope.registrationPlan();
            assertThat(plan.database()).isEqualTo(database);assertThat(plan.expectedSchemas()).isEqualTo(direct.expectedSchemas());assertThat(plan.expectedEntries()).isEqualTo(direct.expectedEntries());
            assertThat(plan.requiredSchemaIds()).containsExactlyElementsOf(configs.stream().sorted().toList());
            var required=direct.expectedEntries().stream().filter(row->row.id()==0||configs.contains(row.schema())).map(ApplicationRegistryInstaller.EntryRow::id).toList();
            assertThat(plan.requiredEntryIds()).containsExactlyElementsOf(required);
            if(action.equals("bootstrap")){assertThat(plan.permittedInsertSchemaIds()).isEqualTo(plan.requiredSchemaIds());assertThat(plan.permittedInsertEntryIds()).isEqualTo(plan.requiredEntryIds());}
            else{assertThat(plan.permittedInsertSchemaIds()).isEmpty();assertThat(plan.permittedInsertEntryIds()).isEmpty();}
        }
        assertThat(read(request(List.of("empty_template"),List.of("start"))).registrationPlan().database()).as("nullable source-only projection").isEqualTo(direct.database());
        assertThat(ApplicationRegistryInstaller.input(registry,registry.select(dev())).database()).isEqualTo("typeser");assertThat(Files.readAllBytes(root.resolve("common-resources/typeser-demo-apps.json"))).isEqualTo(before);
    }

    @Test void fullExpectedSetAndActualContextProjectionForAllThreeSelections() throws Exception {
        fixture();
        for(var configs:List.of(List.of("empty_template"),List.of("demo_typeser"),List.of("empty_template","demo_typeser"))){
            var scope=read(request(configs,List.of("start")));var plan=scope.registrationPlan();
            assertThat(plan.expectedSchemas()).hasSize(2);assertThat(plan.expectedEntries()).hasSize(10);assertThat(plan.permittedInsertSchemaIds()).isEmpty();
            var active=scope.activeEntryPoints(dev(),schemas(),entries());var context=new p.App.RootAppCtxVO(active);
            assertThat(context.entryPoints()).extracting(EntityRootEntryPoint::getId).containsExactlyInAnyOrderElementsOf(plan.requiredEntryIds());
            assertThat(context.entryPoints().stream().filter(point->point.getSchema()!=null).map(point->point.getSchema().getId()).distinct()).containsExactlyInAnyOrderElementsOf(configs);
        }
    }
    @Test void matchingUnselectedMayExistOrBeMissingWithoutBeingAdopted() throws Exception {
        fixture();var scope=read(request(List.of("empty_template"),List.of("start")));
        assertThat(scope.validateExisting(schemas(),entries()).ready()).isTrue();
        assertThat(scope.validateExisting(schemas().stream().filter(schema->schema.getId().equals("empty_template")).toList(),entries().stream().filter(point->point.getSchema()==null||point.getSchema().getId().equals("empty_template")).toList()).ready()).isTrue();
        assertThat(scope.registrationPlan().expectedSchemas()).extracting(ApplicationRegistryInstaller.SchemaRow::id).containsExactly("demo_typeser","empty_template");
    }
    @Test void unselectedMismatchedSchemaStillRefuses() throws Exception {
        fixture();var scope=read(request(List.of("empty_template"),List.of("start")));var schemas=schemas();schemas.stream().filter(row->row.getId().equals("demo_typeser")).findFirst().orElseThrow().setLocalNumber(9);
        assertThatThrownBy(()->scope.validateExisting(schemas,entries())).hasMessage("schema_registration_mismatch");
    }
    @Test void unselectedMismatchedOrDeletedEntryStillRefuses() throws Exception {
        fixture();var scope=read(request(List.of("empty_template"),List.of("start")));var entries=entries();var point=entries.stream().filter(row->row.getId()==15320).findFirst().orElseThrow();point.setOrigin("https://changed.example.test");
        assertThatThrownBy(()->scope.validateExisting(schemas(),entries)).hasMessage("entry_registration_mismatch");point.setOrigin(null);point.setDeleted(true);
        assertThatThrownBy(()->scope.validateExisting(schemas(),entries)).hasMessage("declared_entry_deleted");
    }
    @Test void unknownLiveRegistrationRefusesAndUndeclaredDeletedTombstoneRetainsLegacyMeaning() throws Exception {
        fixture();var scope=read(request(List.of("empty_template"),List.of("start")));var entries=entries();var extra=new EntityRootEntryPoint();extra.setId(20000);extra.setDeleted(false);extra.setSiteId((byte)2);extra.setSchema(schemas().getFirst());extra.setRequestMode(Enums.RequestMode.corp);entries.add(extra);
        assertThatThrownBy(()->scope.validateExisting(schemas(),entries)).hasMessage("entry_registration_mismatch");extra.setDeleted(true);assertThat(scope.validateExisting(schemas(),entries).ready()).isTrue();
        var all=schemas();var rogue=new EntitySchema();rogue.setId("rogue");rogue.setLocalNumber(8);all.add(rogue);
        assertThatThrownBy(()->scope.validateExisting(all,entries)).hasMessage("schema_registration_mismatch");
    }
    @Test void rawAndLegacyNullableTombstonesPreserveTheSameB1Skip()throws Exception{
        fixture();var scope=read(request(List.of("empty_template"),List.of("start")));var schemas=schemas();var entries=entries();
        var legacy=new EntityRootEntryPoint();legacy.setId(20000);legacy.setDeleted(true);entries.add(legacy);
        var raw=SelectedRuntimeScope.RegistrationSnapshot.copyOf(schemas,entries);var tombstone=raw.entries().getLast();
        assertThat(tombstone.siteId()).isNull();assertThat(tombstone.modeText()).isNull();assertThat(tombstone.schemaId()).isNull();assertThat(tombstone.linkedSchema()).isNull();assertThat(tombstone.origin()).isNull();
        assertThat(scope.validateExisting(schemas,entries).ready()).isTrue();assertThat(scope.validateExisting(raw).ready()).isTrue();
        assertThat(scope.activeEntryPoints(dev(),raw)).extracting(EntityRootEntryPoint::getId).containsExactly(0,15200,15210,15220);
        legacy.setDeleted(false);legacy.setSiteId((byte)2);assertThat(raw.entries().getLast()).isEqualTo(tombstone);
        assertThatThrownBy(()->raw.entries().clear()).isInstanceOf(UnsupportedOperationException.class);
    }
    @Test void rawTombstoneTextAndShortAreNotProjectedUntilAfterTheDeletedDecision()throws Exception{
        fixture();var scope=read(request(List.of("empty_template"),List.of("start")));var source=SelectedRuntimeScope.RegistrationSnapshot.copyOf(schemas(),entries());var rows=new ArrayList<>(source.entries());
        var tombstone=new SelectedRuntimeScope.EntryRow(20000,(short)128,null,"legacy-mode",true,UUID.randomUUID(),"",null);rows.add(tombstone);
        var raw=new SelectedRuntimeScope.RegistrationSnapshot(source.schemas(),rows);assertThat(scope.validateExisting(raw).ready()).isTrue();
        assertThat(scope.activeEntryPoints(dev(),raw)).hasSize(4);assertThat(raw.entries().getLast().modeText()).isEqualTo("legacy-mode");assertThat(raw.entries().getLast().siteId()).isEqualTo((short)128);
        rows.set(rows.size()-1,new SelectedRuntimeScope.EntryRow(20000,(short)128,null,"legacy-mode",false,null,null,null));
        assertThatThrownBy(()->scope.validateExisting(new SelectedRuntimeScope.RegistrationSnapshot(source.schemas(),rows))).hasMessage("entry_registration_mismatch");
        rows.set(rows.size()-1,new SelectedRuntimeScope.EntryRow(20000,(short)2,"empty_template","legacy-mode",false,null,null,source.schemas().stream().filter(row->row.id().equals("empty_template")).findFirst().orElseThrow()));
        assertThatThrownBy(()->scope.validateExisting(new SelectedRuntimeScope.RegistrationSnapshot(source.schemas(),rows))).hasMessage("entry_registration_mismatch");
    }
    @Test void b1KeepsLegacyLinkedLeafSemanticsWithoutAdoptingAsStricterEquality()throws Exception{
        fixture();var scope=read(request(List.of("empty_template"),List.of("start")));var schemas=schemas();var entries=entries();var point=entries.stream().filter(row->row.getId()==15220).findFirst().orElseThrow();
        var linked=new EntitySchema();linked.setId(point.getSchema().getId());linked.setLocalNumber(9);linked.setAuthOrigin("https://other.example");point.setSchema(linked);
        var raw=SelectedRuntimeScope.RegistrationSnapshot.copyOf(schemas,entries);
        assertThat(scope.validateExisting(schemas,entries).ready()).isTrue();assertThat(scope.validateExisting(raw).ready()).isTrue();assertThat(raw.entries().stream().filter(row->row.id()==15220).findFirst().orElseThrow().linkedSchema().localNumber()).isEqualTo(9);
        var identity=new SelectedRuntimeContext.DataIdentity(new ExistingDatabasePreflight.TargetIdentity("typeser_dev","data-oid","data-system"),"data-settings");
        assertThatThrownBy(()->new SelectedRuntimeContext.Observation(schemas,entries,Set.of("empty_template"),identity)).hasMessage("context_snapshot_schema_mismatch");
        assertThatThrownBy(()->new SelectedRuntimeContext.Observation(raw,Set.of("empty_template"),identity)).hasMessage("context_snapshot_schema_mismatch");
        linked.setLocalNumber(10);assertThat(scope.validateExisting(schemas,entries).ready()).isTrue();
        linked.setLocalNumber(100);assertThatThrownBy(()->scope.validateExisting(schemas,entries)).hasMessage("Schema local_number must be in 1..99: empty_template");
    }
    @Test void rawRequiredAndDuplicateChecksPrecedeDeletedSkip()throws Exception{
        fixture();var scope=read(request(List.of("empty_template"),List.of("start")));var raw=SelectedRuntimeScope.RegistrationSnapshot.copyOf(schemas(),entries());
        for(var extra:List.of(new SelectedRuntimeScope.EntryRow(null,null,null,null,true,null,null,null),new SelectedRuntimeScope.EntryRow(20000,null,null,null,null,null,null,null),new SelectedRuntimeScope.EntryRow(0,null,null,null,true,null,null,null))){
            var rows=new ArrayList<>(raw.entries());rows.add(extra);assertThatThrownBy(()->scope.validateExisting(new SelectedRuntimeScope.RegistrationSnapshot(raw.schemas(),rows))).hasMessage("entry_registration_mismatch");
        }
        var rows=new ArrayList<>(raw.entries());rows.set(1,new SelectedRuntimeScope.EntryRow(rows.get(1).id(),null,null,"old-mode",true,null,null,null));
        assertThatThrownBy(()->scope.validateExisting(new SelectedRuntimeScope.RegistrationSnapshot(raw.schemas(),rows))).hasMessage("declared_entry_deleted");
    }
    @Test void bootstrapPermissionDoesNotPretendThatAnActiveContextExists() throws Exception {
        fixture();var bootstrap=read(request(List.of("empty_template"),List.of("bootstrap","start")));var plan=bootstrap.registrationPlan();
        assertThat(plan.permittedInsertSchemaIds()).containsExactly("empty_template");assertThat(plan.permittedInsertEntryIds()).containsExactly(0,15200,15210,15220);
        assertThat(bootstrap.validateExisting(List.of(),List.of()).ready()).isFalse();
        assertThatThrownBy(()->bootstrap.activeEntryPoints(dev(),List.of(),List.of())).hasMessage("selected_registration_missing");
        var start=read(request(List.of("empty_template"),List.of("start")));assertThatThrownBy(()->start.validateExisting(List.of(),List.of())).hasMessage("selected_registration_missing");
    }
    @Test void contextIsInstanceBoundAndRegistryDriftRequiresAnotherRun() throws Exception {
        fixture();var scope=read(request(List.of("empty_template"),List.of("start")));
        assertThatThrownBy(()->scope.request().run().scope().configurations().add("demo_typeser")).isInstanceOf(UnsupportedOperationException.class);
        assertThat(Arrays.stream(SelectedRuntimeScope.class.getDeclaredFields()).anyMatch(field->java.lang.reflect.Modifier.isStatic(field.getModifiers()))).isFalse();
        Files.writeString(root.resolve("common-resources/typeser-demo-apps.json"),Files.readString(root.resolve("common-resources/typeser-demo-apps.json"))+"\n");assertThatThrownBy(scope::assertCurrent).hasMessage("runtime_scope_drift");
    }
    @Test void mixedOrMissingProfileAndWrongRunRefuse() throws Exception {
        fixture();var input=request(List.of("empty_template"),List.of("start"));var scope=read(input);
        assertThatThrownBy(()->scope.requireEnvironment(new MockEnvironment())).isInstanceOf(IllegalStateException.class);
        assertThatThrownBy(()->SelectedRuntimeScope.read(root,"33333333-3333-4333-8333-333333333333",input.toString())).hasMessage("runtime_run_mismatch");
    }
    @Test void stableRunAllowsANewFirstPublicationActionWithoutChangingScopeOrBuildIdentity() throws Exception {
        fixture();var startup=request(List.of("demo_typeser"),List.of("start"));var later=request(List.of("demo_typeser"),List.of("first-publication"));
        later.put("requestId","33333333-3333-4333-8333-333333333333");var identity=new LinkedHashMap<String,Object>();identity.put("format",1);identity.put("kind","selected-runtime-action");identity.put("requestId",later.get("requestId").textValue());identity.put("runScopeId",later.at("/run/runScopeId").textValue());identity.put("actions",List.of("first-publication"));later.put("actionId",sha(identity));
        var first=read(startup);var second=read(later);assertThat(second.request().run()).isEqualTo(first.request().run());assertThat(second.request().actionId()).isNotEqualTo(first.request().actionId());
        assertThat(second.destinations()).containsExactly(new SelectedRuntimeScope.Destination("demo_typeser","demo_typeser.dba","demo_typeser.app"));
    }
    @Test void strictWireRejectsScalarCoercionAndPreservesNumericOneSemantics() throws Exception {
        fixture();var input=request(List.of("empty_template"),List.of("start"));
        for(var pointer:List.of("","/run","/run/scope"))for(var value:List.of("string","fraction")){
            var changed=input.deepCopy();var target=(ObjectNode)(pointer.isEmpty()?changed:changed.at(pointer));if(value.equals("string"))target.put("format","1");else target.put("format",1.5);
            assertThatThrownBy(()->read(changed)).hasMessage("runtime_intent_invalid");
        }
        var numeric=input.deepCopy();numeric.put("format",1.0);((ObjectNode)numeric.at("/run/scope")).put("format",1.0);assertThat(read(numeric).request().run().scope().scopeId()).isEqualTo(read(input).request().run().scope().scopeId());
        var extra=input.deepCopy();extra.put("password","SYNTHETIC-SECRET");assertThatThrownBy(()->read(extra)).hasMessage("runtime_intent_invalid");
    }
    @Test void destinationConventionIsOnlyRequiredForFirstPublication() throws Exception {
        fixture();var json=(ObjectNode)new ObjectMapper().readTree(Files.readString(root.resolve("common-resources/typeser-demo-apps.json")));var apps=(ObjectNode)json.get("applications");apps.set("empty.portal",apps.remove("empty_template.app"));Files.writeString(root.resolve("common-resources/typeser-demo-apps.json"),json.toString());
        assertThat(read(request(List.of("empty_template"),List.of("check"))).summary().get("destinations")).isEqualTo(List.of());
        assertThatThrownBy(()->read(request(List.of("empty_template"),List.of("first-publication"))).summary()).hasMessage("first_start_destination_contract_mismatch");
    }

    /** Bounded cross-language fixture adapter, never the application entry point. */
    public static void main(String[] args) throws Exception {
        if(args.length!=0)throw new IllegalArgumentException("No live arguments accepted");var bytes=System.in.readNBytes(65537);if(bytes.length>65536)throw new IllegalArgumentException("Fixture too large");
        var mapper=new ObjectMapper();var vectors=mapper.readTree(bytes);if(!vectors.isArray())throw new IllegalArgumentException("Fixture array required");var results=new ArrayList<Map<String,Object>>();
        for(var vector:vectors){
            try{var scope=SelectedRuntimeScope.read(Path.of(vector.get("root").textValue()),vector.get("expectedRunId").textValue(),vector.get("wire").textValue());results.add(Map.of("id",vector.get("id").textValue(),"ok",true,"summary",scope.summary()));}
            catch(IllegalStateException error){results.add(Map.of("id",vector.get("id").textValue(),"ok",false,"code",error.getMessage()));}
        }
        System.out.println(mapper.writeValueAsString(results));
    }
}
