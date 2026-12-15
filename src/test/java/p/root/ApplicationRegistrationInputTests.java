package p.root;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.mock.env.MockEnvironment;
import javax.sql.DataSource;
import java.nio.file.*;
import java.security.MessageDigest;
import java.sql.*;
import java.util.*;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

/** Actual registration/scope owners with synthetic roots and JDBC doubles, never SQL execution. */
class ApplicationRegistrationInputTests {
    @TempDir Path temporary;
    private MockEnvironment environment(String profile){var result=new MockEnvironment();result.setActiveProfiles(profile);return result;}
    private ApplicationRegistry registry()throws Exception{return ApplicationRegistry.parse(Files.readString(Path.of(System.getProperty("typeser.project-root")).resolve("common-resources/typeser-demo-apps.json")));}
    private ApplicationRegistryInstaller.Input full()throws Exception{var registry=registry();return ApplicationRegistryInstaller.input(registry,registry.select(environment("dev")));}
    private List<String> configs(String selection){return selection.equals("both")?List.of("demo_typeser","empty_template"):List.of(selection);}
    private String digest(Object value)throws Exception{return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(value instanceof byte[] bytes?bytes:new ObjectMapper().writeValueAsBytes(value)));}
    private SelectedRuntimeScope selected(String selection,String action)throws Exception{
        var root=temporary.resolve("case-"+UUID.randomUUID());Files.createDirectory(root);Files.writeString(root.resolve("pom.xml"),"<project/>");
        Files.createDirectories(root.resolve("common-resources"));
        Files.copy(Path.of(System.getProperty("typeser.project-root")).resolve("common-resources/typeser-demo-apps.json"),root.resolve("common-resources/typeser-demo-apps.json"));
        var registry=registry();var configs=configs(selection);var apps=registry.applications().entrySet().stream().filter(entry->configs.contains(entry.getValue().schema())).map(Map.Entry::getKey).sorted().toList();
        var scope=new LinkedHashMap<String,Object>();scope.put("format",1);scope.put("root",root.toString());scope.put("environment","dev");scope.put("registrySha256",digest(Files.readAllBytes(root.resolve("common-resources/typeser-demo-apps.json"))));scope.put("configurations",configs);scope.put("applications",apps);scope.put("scopeId",digest(scope));
        var run=new LinkedHashMap<String,Object>();run.put("format",1);run.put("kind","selected-runtime-scope");run.put("runId","11111111-1111-4111-8111-111111111111");run.put("scope",scope);run.put("database",null);run.put("runScopeId",digest(run));
        var identity=new LinkedHashMap<String,Object>();identity.put("format",1);identity.put("kind","selected-runtime-action");identity.put("requestId","22222222-2222-4222-8222-222222222222");identity.put("runScopeId",run.get("runScopeId"));identity.put("actions",List.of(action));
        var wire=new LinkedHashMap<String,Object>();wire.put("format",1);wire.put("kind","selected-runtime-action");wire.put("requestId",identity.get("requestId"));wire.put("run",run);wire.put("actions",List.of(action));wire.put("actionId",digest(identity));
        return SelectedRuntimeScope.read(root,(String)run.get("runId"),new ObjectMapper().writeValueAsString(wire));
    }
    private List<EntitySchema> schemas()throws Exception{
        var result=new ArrayList<EntitySchema>();for(var row:full().expectedSchemas()){var schema=new EntitySchema();schema.setId(row.id());schema.setLocalNumber(row.localNumber());schema.setAuthOrigin(row.authOrigin());result.add(schema);}return result;
    }
    private List<EntityRootEntryPoint> entries(List<EntitySchema> schemas)throws Exception{
        var result=new ArrayList<EntityRootEntryPoint>();for(var row:full().expectedEntries()){
            var point=new EntityRootEntryPoint();point.setId(row.id());point.setSiteId((byte)row.siteId());point.setDeleted(false);point.setOrigin(row.origin());
            if(row.schema()!=null)point.setSchema(schemas.stream().filter(schema->schema.getId().equals(row.schema())).findFirst().orElseThrow());
            if(row.requestMode()!=null)point.setRequestMode(Enums.RequestMode.valueOf(row.requestMode()));result.add(point);
        }return result;
    }
    private ApplicationRegistryInstaller.Input input(ApplicationRegistryInstaller.Input source,List<String> requiredSchemas,List<Integer> requiredEntries,List<String> insertSchemas,List<Integer> insertEntries){
        return new ApplicationRegistryInstaller.Input(1,source.database(),source.expectedSchemas(),source.expectedEntries(),requiredSchemas,requiredEntries,insertSchemas,insertEntries);
    }

    @ParameterizedTest @ValueSource(strings={"dev","local_prod","local_qa","prod","qa"})
    void everyDirectProfileProducesTheSameVersionWithItsExistingFullContract(String profile)throws Exception{
        var registry=ApplicationRegistry.parse(ApplicationRegistryTests.registryFixture());var selection=registry.select(environment(profile));var input=ApplicationRegistryInstaller.input(registry,selection);
        assertThat(input.format()).isEqualTo(1);assertThat(input.database()).isEqualTo(selection.deployment().database());
        assertThat(input.requiredSchemaIds()).containsExactlyElementsOf(input.expectedSchemas().stream().map(ApplicationRegistryInstaller.SchemaRow::id).toList());
        assertThat(input.requiredEntryIds()).containsExactlyElementsOf(input.expectedEntries().stream().map(ApplicationRegistryInstaller.EntryRow::id).toList()).contains(0);
        assertThat(input.permittedInsertSchemaIds()).isEqualTo(selection.authoring()?input.requiredSchemaIds():List.of());assertThat(input.permittedInsertEntryIds()).isEqualTo(selection.authoring()?input.requiredEntryIds():List.of());
        var wire=new ObjectMapper().valueToTree(input);var fields=new HashSet<String>();wire.fieldNames().forEachRemaining(fields::add);
        assertThat(fields).containsExactlyInAnyOrder("format","database","expectedSchemas","expectedEntries","requiredSchemaIds","requiredEntryIds","permittedInsertSchemaIds","permittedInsertEntryIds");
        assertThat(wire.get("format").isInt()).isTrue();assertThat(wire.get("expectedSchemas").size()).isEqualTo(input.expectedSchemas().size());assertThat(wire.get("expectedEntries").size()).isEqualTo(input.expectedEntries().size());
        var root=wire.get("expectedEntries").get(0);assertThat(root.get("id").intValue()).isZero();assertThat(root.get("schema").isNull()).isTrue();assertThat(root.get("requestMode").isNull()).isTrue();assertThat(root.has("origin")).isTrue();
    }
    @ParameterizedTest @ValueSource(strings={"empty_template","demo_typeser","both"})
    void selectedStartAndBootstrapShareFullExpectedRowsAndOnlyExplicitSubsets(String choice)throws Exception{
        var full=full();var start=selected(choice,"start").registrationPlan();var bootstrap=selected(choice,"bootstrap").registrationPlan();
        for(var input:List.of(start,bootstrap)){
            assertThat(input.format()).isEqualTo(1);assertThat(input.expectedSchemas()).isEqualTo(full.expectedSchemas());assertThat(input.expectedEntries()).isEqualTo(full.expectedEntries());
            assertThat(input.requiredSchemaIds()).isEqualTo(configs(choice));
            assertThat(input.requiredEntryIds()).containsExactlyElementsOf(full.expectedEntries().stream().filter(row->row.id()==0||configs(choice).contains(row.schema())).map(ApplicationRegistryInstaller.EntryRow::id).toList());
        }
        assertThat(start.permittedInsertSchemaIds()).isEmpty();assertThat(start.permittedInsertEntryIds()).isEmpty();
        assertThat(bootstrap.permittedInsertSchemaIds()).isEqualTo(bootstrap.requiredSchemaIds());assertThat(bootstrap.permittedInsertEntryIds()).isEqualTo(bootstrap.requiredEntryIds()).contains(0);
    }
    @ParameterizedTest @ValueSource(strings={"requiredSchemas","requiredEntries","insertSchemas","insertEntries"})
    void everySubsetRejectsUnknownDuplicateAndNullMembers(String field)throws Exception{
        var full=full();for(var kind:List.of("unknown","duplicate","null")){
            var names=new ArrayList<>(full.requiredSchemaIds());var ids=new ArrayList<>(full.requiredEntryIds());
            if(kind.equals("unknown")){names.add("unknown");ids.add(20000);}else if(kind.equals("duplicate")){names.add(names.getFirst());ids.add(ids.getFirst());}else{names.add(null);ids.add(null);}
            assertThatThrownBy(()->input(full,field.equals("requiredSchemas")?names:full.requiredSchemaIds(),field.equals("requiredEntries")?ids:full.requiredEntryIds(),field.equals("insertSchemas")?names:full.permittedInsertSchemaIds(),field.equals("insertEntries")?ids:full.permittedInsertEntryIds())).hasMessage("registration_subset_invalid");
        }
    }
    @ParameterizedTest @ValueSource(ints={0,2,-1})
    void thereIsNoLegacyOrFutureVersionFallback(int version)throws Exception{
        var full=full();assertThatThrownBy(()->new ApplicationRegistryInstaller.Input(version,full.database(),full.expectedSchemas(),full.expectedEntries(),full.requiredSchemaIds(),full.requiredEntryIds(),List.of(),List.of())).hasMessage("registration_input_invalid");
    }
    @Test void rootMustBeExpectedAndRequiredAndCannotBecomeAnOrdinaryEntry()throws Exception{
        var full=full();assertThatThrownBy(()->new ApplicationRegistryInstaller.Input(1,full.database(),full.expectedSchemas(),full.expectedEntries().stream().filter(row->row.id()!=0).toList(),full.requiredSchemaIds(),full.requiredEntryIds(),List.of(),List.of())).hasMessage("registration_root_required");
        assertThatThrownBy(()->input(full,full.requiredSchemaIds(),full.requiredEntryIds().stream().filter(id->id!=0).toList(),List.of(),List.of())).hasMessage("registration_root_required");
        var rows=new ArrayList<>(full.expectedEntries());rows.set(0,new ApplicationRegistryInstaller.EntryRow(0,1,"empty_template","corp",null));
        assertThatThrownBy(()->new ApplicationRegistryInstaller.Input(1,full.database(),full.expectedSchemas(),rows,full.requiredSchemaIds(),full.requiredEntryIds(),List.of(),List.of())).hasMessage("registration_input_invalid");
    }
    @Test void insertionOutsideRequirementsAndRequiredEntryWithoutItsSchemaRefuse()throws Exception{
        var full=full();assertThatThrownBy(()->input(full,List.of(),List.of(0),List.of("demo_typeser"),List.of())).hasMessage("registration_insert_not_required");
        assertThatThrownBy(()->input(full,List.of(),List.of(0),List.of(),List.of(15320))).hasMessage("registration_insert_not_required");
        assertThatThrownBy(()->input(full,List.of(),List.of(0,15220),List.of(),List.of())).hasMessage("registration_entry_schema_not_required");
        // A required, already-present schema need not be permitted for insertion to permit its entry.
        assertThat(input(full,List.of("empty_template"),List.of(0,15220),List.of(),List.of(15220)).permittedInsertSchemaIds()).isEmpty();
    }
    @ParameterizedTest @ValueSource(ints={0,100})
    void unselectedSchemasMustAlsoHaveValidNumbers(int number)throws Exception{
        var full=full();var schemas=new ArrayList<>(full.expectedSchemas());
        schemas.add(new ApplicationRegistryInstaller.SchemaRow("invalid_number",number,null));
        assertThatThrownBy(()->new ApplicationRegistryInstaller.Input(1,full.database(),schemas,full.expectedEntries(),
            full.requiredSchemaIds(),full.requiredEntryIds(),List.of(),List.of())).hasMessage("registration_input_invalid");
    }
    @Test void fullRowsCannotHaveDuplicateIdsOrSchemaNumbers()throws Exception{
        var full=full();var schemas=new ArrayList<>(full.expectedSchemas());schemas.add(schemas.getFirst());
        assertThatThrownBy(()->new ApplicationRegistryInstaller.Input(1,full.database(),schemas,full.expectedEntries(),full.requiredSchemaIds(),full.requiredEntryIds(),List.of(),List.of())).hasMessage("registration_input_invalid");
        schemas.set(schemas.size()-1,new ApplicationRegistryInstaller.SchemaRow("rogue",schemas.getFirst().localNumber(),null));
        assertThatThrownBy(()->new ApplicationRegistryInstaller.Input(1,full.database(),schemas,full.expectedEntries(),full.requiredSchemaIds(),full.requiredEntryIds(),List.of(),List.of())).hasMessage("registration_input_invalid");
        var entries=new ArrayList<>(full.expectedEntries());entries.add(entries.getLast());assertThatThrownBy(()->new ApplicationRegistryInstaller.Input(1,full.database(),full.expectedSchemas(),entries,full.requiredSchemaIds(),full.requiredEntryIds(),List.of(),List.of())).hasMessage("registration_input_invalid");
    }
    @Test void inputSnapshotsHaveNoMutableAliasesOrStaticState()throws Exception{
        var full=full();var schemas=new ArrayList<>(full.expectedSchemas());var entries=new ArrayList<>(full.expectedEntries());var names=new ArrayList<>(full.requiredSchemaIds());var ids=new ArrayList<>(full.requiredEntryIds());
        var snapshot=new ApplicationRegistryInstaller.Input(1,full.database(),schemas,entries,names,ids,names,ids);schemas.clear();entries.clear();names.clear();ids.clear();assertThat(snapshot).isEqualTo(full);
        assertThatThrownBy(()->snapshot.expectedSchemas().clear()).isInstanceOf(UnsupportedOperationException.class);assertThatThrownBy(()->snapshot.permittedInsertEntryIds().clear()).isInstanceOf(UnsupportedOperationException.class);
        for(var type:List.of(ApplicationRegistryInstaller.class,ApplicationRegistryInstaller.Input.class))assertThat(Arrays.stream(type.getDeclaredFields()).anyMatch(field->java.lang.reflect.Modifier.isStatic(field.getModifiers()))).isFalse();
    }
    @ParameterizedTest @ValueSource(strings={"empty_template","demo_typeser","both"})
    void fullExistingValidationStillSeesUnselectedMismatchDeletedUnknownAndMissing(String choice)throws Exception{
        var scope=selected(choice,"start");var schemas=schemas();var entries=entries(schemas);assertThat(scope.validateExisting(schemas,entries).ready()).isTrue();
        var required=scope.registrationPlan();assertThat(scope.validateExisting(schemas.stream().filter(row->required.requiredSchemaIds().contains(row.getId())).toList(),entries.stream().filter(row->required.requiredEntryIds().contains(row.getId())).toList()).ready()).isTrue();
        var checkedSchema=schemas.stream().filter(row->!configs(choice).contains(row.getId())).findFirst().orElse(schemas.getFirst());var oldNumber=checkedSchema.getLocalNumber();checkedSchema.setLocalNumber(9);
        assertThatThrownBy(()->scope.validateExisting(schemas,entries)).hasMessage("schema_registration_mismatch");checkedSchema.setLocalNumber(oldNumber);
        var point=entries.stream().filter(row->row.getSchema()!=null&&row.getSchema().getId().equals(checkedSchema.getId())).findFirst().orElseThrow();var oldOrigin=point.getOrigin();point.setOrigin("https://changed.example.test");
        assertThatThrownBy(()->scope.validateExisting(schemas,entries)).hasMessage("entry_registration_mismatch");point.setOrigin(oldOrigin);point.setDeleted(true);assertThatThrownBy(()->scope.validateExisting(schemas,entries)).hasMessage("declared_entry_deleted");point.setDeleted(false);
        var unknown=new EntityRootEntryPoint();unknown.setId(20000);unknown.setSiteId((byte)2);unknown.setSchema(schemas.getFirst());unknown.setRequestMode(Enums.RequestMode.corp);unknown.setDeleted(false);entries.add(unknown);
        assertThatThrownBy(()->scope.validateExisting(schemas,entries)).hasMessage("entry_registration_mismatch");unknown.setDeleted(true);assertThat(scope.validateExisting(schemas,entries).ready()).isTrue();
        var rogue=new EntitySchema();rogue.setId("rogue");rogue.setLocalNumber(9);schemas.add(rogue);assertThatThrownBy(()->scope.validateExisting(schemas,entries)).hasMessage("schema_registration_mismatch");
        assertThatThrownBy(()->scope.validateExisting(List.of(),List.of())).hasMessage("selected_registration_missing");var bootstrap=selected(choice,"bootstrap");assertThat(bootstrap.validateExisting(List.of(),List.of()).ready()).isFalse();assertThatThrownBy(()->bootstrap.activeEntryPoints(environment("dev"),List.of(),List.of())).hasMessage("selected_registration_missing");
    }
    @Test void currentScopeIsRequiredWhenProducingAnotherInput()throws Exception{
        var scope=selected("empty_template","bootstrap");var input=scope.registrationPlan();var registry=Path.of(scope.request().run().scope().root()).resolve("common-resources/typeser-demo-apps.json");Files.writeString(registry,Files.readString(registry)+"\n");
        assertThatThrownBy(scope::registrationPlan).hasMessage("runtime_scope_drift");assertThat(input.requiredSchemaIds()).containsExactly("empty_template");
    }
    @ParameterizedTest @ValueSource(strings={"dev","prod"})
    void actualTransactionTransmitsOnlyVersionOneAndUsesThePackagedSql(String profile)throws Exception{
        var registry=ApplicationRegistry.parse(ApplicationRegistryTests.registryFixture());var selection=registry.select(environment(profile));var source=mock(DataSource.class);var connection=mock(Connection.class);var statement=mock(Statement.class);var parameter=mock(PreparedStatement.class);
        when(source.getConnection()).thenReturn(connection);when(connection.getAutoCommit()).thenReturn(true);when(connection.createStatement()).thenReturn(statement);when(connection.prepareStatement(anyString())).thenReturn(parameter);
        ApplicationRegistryInstaller.synchronize(source,registry,selection);var payload=org.mockito.ArgumentCaptor.forClass(String.class);verify(parameter).setString(eq(1),payload.capture());
        assertThat(new ObjectMapper().readTree(payload.getValue())).isEqualTo(new ObjectMapper().valueToTree(ApplicationRegistryInstaller.input(registry,selection)));
        String sql;try(var resource=ApplicationRegistryInstaller.class.getResourceAsStream("/sql/bootstrap/0200-register-applications.sql")){assertThat(resource).isNotNull();sql=new String(resource.readAllBytes(),java.nio.charset.StandardCharsets.UTF_8);}
        var order=inOrder(connection,statement,parameter);order.verify(connection).setAutoCommit(false);order.verify(statement).execute("CREATE TEMP TABLE r1_registration_input(payload jsonb NOT NULL) ON COMMIT DROP");order.verify(parameter).executeUpdate();order.verify(statement).execute(sql);order.verify(connection).commit();order.verify(connection).setAutoCommit(true);order.verify(connection).close();verify(connection,never()).rollback();
    }
    @Test void unknownCommitOutcomeNeverRetriesTheRegistration()throws Exception{
        var registry=registry();var source=mock(DataSource.class);var connection=mock(Connection.class);var statement=mock(Statement.class);var parameter=mock(PreparedStatement.class);var failure=new SQLException("Synthetic unknown commit outcome","08006");
        when(source.getConnection()).thenReturn(connection);when(connection.getAutoCommit()).thenReturn(true);when(connection.createStatement()).thenReturn(statement);when(connection.prepareStatement(anyString())).thenReturn(parameter);doThrow(failure).when(connection).commit();
        assertThatThrownBy(()->ApplicationRegistryInstaller.synchronize(source,registry,registry.select(environment("dev")))).hasCause(failure);verify(source).getConnection();verify(statement).execute(startsWith("-- Input"));verify(connection).commit();verify(connection).rollback();verify(connection).close();
    }
    @Test void nonFreshConnectionRefusesBeforeAnyStatementOrTransactionChange()throws Exception{
        var registry=registry();var source=mock(DataSource.class);var connection=mock(Connection.class);when(source.getConnection()).thenReturn(connection);when(connection.getAutoCommit()).thenReturn(false);
        assertThatThrownBy(()->ApplicationRegistryInstaller.synchronize(source,registry,registry.select(environment("dev")))).hasMessageContaining("fresh connection");verify(connection,never()).createStatement();verify(connection,never()).prepareStatement(anyString());verify(connection,never()).setAutoCommit(anyBoolean());verify(connection).close();
    }
}
