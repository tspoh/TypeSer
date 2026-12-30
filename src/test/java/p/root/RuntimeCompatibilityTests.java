package p.root;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import java.nio.file.*;
import java.sql.*;
import java.util.*;
import java.util.concurrent.atomic.AtomicLong;
import java.util.function.UnaryOperator;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

/** Independent reviewed SQL-contract vectors and JDBC doubles. Never opens a DataSource. */
class RuntimeCompatibilityTests {
    @Test void objectWriterOwnsNormalRefusalRollbackWithoutSwallowingHookSqlErrors() throws Exception {
        var sql=Files.readString(Path.of("src/sql/runtime/2000-core-f.sql"));
        int start=sql.indexOf("CREATE PROCEDURE a_save_object_row("),end=sql.indexOf("CREATE PROCEDURE a_write_object_candidate(",start);
        assertThat(start).isGreaterThanOrEqualTo(0);assertThat(end).isGreaterThan(start);
        var writer=sql.substring(start,end);
        var markers=List.of("save_refused boolean := false","execute BeforeWrite trigger chain",
                "'INSERT INTO %I.%I (%s) SELECT %s FROM %s RETURNING %I, %I'","CALL a_blob_store",
                "execute OnWrite trigger chain","END write_pipeline;","save_refused := true;",
                "RAISE EXCEPTION USING ERRCODE = 'R1001', MESSAGE = 'Object save refused'",
                "IF NOT result.failed THEN","PERFORM a_event_log_emit","\nEXCEPTION",
                "IF NOT save_refused OR SQLSTATE <> 'R1001' THEN");
        var positions=new LinkedHashMap<String,Integer>();
        for(var marker:markers){int at=writer.indexOf(marker);assertThat(at).as("Required writer source marker: %s",marker).isGreaterThanOrEqualTo(0);positions.put(marker,at);}
        for(int index=0;index<markers.size()-1;index++)assertThat(positions.get(markers.get(index))).isLessThan(positions.get(markers.get(index+1)));
        int pipelineEnd=writer.indexOf("END write_pipeline;"),flag=writer.indexOf("save_refused := true;");
        assertThat(writer.substring(pipelineEnd,flag)).contains("IF result.failed THEN");
        assertThat(writer.split(java.util.regex.Pattern.quote("save_refused := true;"),-1)).hasSize(2);
        int cleanupStart=writer.indexOf("\nEXCEPTION",flag);assertThat(cleanupStart).isGreaterThanOrEqualTo(0);
        var cleanup=writer.substring(cleanupStart);
        assertThat(writer).doesNotContain("a_write_old_", "old_data_rel", "old_data_snapshot", "to_jsonb(previous)");
        assertThat(writer).contains("previous_fields", "write_state := handler.write_state", "in_data_row := handler.in_object_row",
                "USING trigger_name,ctx,result,on_write_ctx,stored_row")
                .doesNotContain("CREATE TEMP TABLE", "DROP TABLE", "in_data_rel", "a_write_data_", "a_write_slots");
        assertThat(cleanup).contains("IF NOT save_refused OR SQLSTATE <> 'R1001' THEN","RAISE;");
        assertThat(cleanup).doesNotContain("IF result.failed","a_log_exception");
        assertThat(writer).doesNotContain("COMMIT;","ROLLBACK;","COMMIT AND CHAIN","ROLLBACK AND CHAIN");
        var boundaries=sql.substring(end,sql.indexOf("-- Browser entry points invoke these writers",end));
        assertThat(boundaries).contains("IF NOT result.failed THEN","INTO STRICT data USING actual_ref",
                "a_write_object_candidate").doesNotContain("CREATE TEMP TABLE", "DROP TABLE", "a_write_data_");
        assertThat(boundaries).contains("CALL a_save_object_row(ctx,result,type_id,inserting,actual_ref,version,candidate,")
                .doesNotContain("a_write_acquire", "a_write_release", "a_write_slots");
    }

    @ParameterizedTest
    @ValueSource(strings={"2200-independent-info-register.sql","2300-recorder-register.sql","4500-accounting-document.sql"})
    void registerAndPostingWritersUseValuesWithoutStagingRelations(String file) throws Exception {
        var sql=Files.readString(Path.of("src/sql/runtime",file));
        assertThat(sql).doesNotContain("old_data_rel","stored_data_rel","candidate_data_rel","memory_data_rel","sets_rel")
                .doesNotContainPattern("(?i)\\bCREATE\\s+(?:TEMP|TEMPORARY)\\s+TABLE\\b");
    }

    record TypeFixture(String name,String kind,long base,boolean notNull,String expression,int checks) {}
    record ColumnFixture(String table,int ordinal,String name,String type,int modifier,boolean notNull) {}
    static List<TypeFixture> fixtureTypes(){return List.of(
                new TypeFixture("a_request_mode_enum","e",0,false,null,0),
                new TypeFixture("a_auth_vendor_enum","e",0,false,null,0),
                new TypeFixture("a_type_typ","e",0,false,null,0),
                new TypeFixture("a_t_typ","e",0,false,null,0),
                new TypeFixture("a_attr_typ","e",0,false,null,0),
                new TypeFixture("a_table_id_domain","d",25,false,null,1),
                new TypeFixture("a_auth_user_uuid","d",2950,false,null,1),
                new TypeFixture("a_session_uuid","d",2950,false,null,1),
                new TypeFixture("a_site_ref","d",2950,false,null,0),
                new TypeFixture("a_auth_version","d",23,true,"0",0),
                new TypeFixture("a_ctx","c",0,false,null,0),
                new TypeFixture("a_result","c",0,false,null,0));}
    static List<ColumnFixture> fixtureColumns(){return List.of(
                new ColumnFixture("a_auth_user",1,"id","s.a_auth_user_uuid",-1,true),
                new ColumnFixture("a_auth_user",2,"email","pg_catalog.varchar",258,false),
                new ColumnFixture("a_auth_user",3,"auth_vendor","s.a_auth_vendor_enum",-1,false),
                new ColumnFixture("a_auth_user",4,"auth_subject","pg_catalog.varchar",259,false),
                new ColumnFixture("a_auth_user",5,"refresh_token","pg_catalog.text",-1,false),
                new ColumnFixture("a_auth_user",6,"name_from_vendor","pg_catalog.text",-1,true),
                new ColumnFixture("a_auth_user",7,"picture_from_vendor","pg_catalog.text",-1,false),
                new ColumnFixture("a_auth_user",8,"refreshed","pg_catalog.timestamptz",-1,false),
                new ColumnFixture("a_auth_user",9,"version","s.a_auth_version",-1,true),
                new ColumnFixture("a_auth_user",10,"dba","pg_catalog.bool",-1,false),
                new ColumnFixture("a_auth_user",11,"corp","pg_catalog.bool",-1,false),
                new ColumnFixture("a_auth_user",12,"dev","pg_catalog.bool",-1,false),
                new ColumnFixture("a_auth_user",13,"debug","pg_catalog.bool",-1,false),
                new ColumnFixture("a_auth_session",1,"id","s.a_session_uuid",-1,true),
                new ColumnFixture("a_auth_session",2,"owner","s.a_auth_user_uuid",-1,true),
                new ColumnFixture("a_auth_session",3,"site_id","pg_catalog.int2",-1,true),
                new ColumnFixture("a_auth_session",4,"token_hash","pg_catalog.bytea",-1,false),
                new ColumnFixture("a_auth_session",5,"bootstrap_hash","pg_catalog.bytea",-1,false),
                new ColumnFixture("a_auth_session",6,"bootstrap_expire","pg_catalog.timestamptz",-1,false),
                new ColumnFixture("a_auth_session",7,"expire","pg_catalog.timestamptz",-1,true),
                new ColumnFixture("a_auth_session",8,"version","s.a_auth_version",-1,true),
                new ColumnFixture("a_runtime_publication",1,"singleton","pg_catalog.bool",-1,true),
                new ColumnFixture("a_runtime_publication",2,"pg_version","pg_catalog.int8",-1,true),
                new ColumnFixture("a_runtime_site_publication",1,"entry_point_id","pg_catalog.int4",-1,true),
                new ColumnFixture("a_runtime_site_publication",2,"deploy_version","pg_catalog.int8",-1,true),
                new ColumnFixture("a_runtime_site_publication",3,"deployed_pg_version","pg_catalog.int8",-1,true),
                new ColumnFixture("a_runtime_site_publication",4,"bundle_id","pg_catalog.uuid",-1,true),
                new ColumnFixture("a_runtime_site_publication",5,"published_at","pg_catalog.timestamptz",-1,false),
                new ColumnFixture("a_runtime_site_publication",6,"git_sha","pg_catalog.text",-1,false));}
    static Map<String,List<String>> fixtureEnums(){return Map.ofEntries(
                Map.entry("a_request_mode_enum",List.of("www","auth","dba","dev","corp")),
                Map.entry("a_auth_vendor_enum",List.of("google","apple","microsoft","debug")),
                Map.entry("a_type_typ",List.of("md_boolean","md_number","md_string","md_temporal","md_ref_union","md_scalar_ref_union","md_memory_object","md_site","md_catalog","md_document","md_enum","md_characteristic_type_plan","md_settings","md_info_register","md_accumulation_register","md_turnover_register","md_blob","md_independent_info_register","md_exchange_plan","md_chart_of_accounts","md_accounting_register")),
                Map.entry("a_t_typ",List.of("d","f","u","s","c","r","t")),
                Map.entry("a_attr_typ",List.of("s","a","e","t","d","i","r","q")));}
    static final class CatalogFixture {
        final List<String> names;
        final Set<String> published=new HashSet<>();
        final Map<String,UnaryOperator<List<Object[]>>> edits=new HashMap<>();
        final List<String> prepared=new ArrayList<>(),executed=new ArrayList<>(),sqls=new ArrayList<>();
        final List<PreparedStatement> statements=new ArrayList<>();
        final List<ResultSet> results=new ArrayList<>();
        UUID administrator=UUID.fromString("6c90367b-909a-400e-8ee2-c6b163340001");
        String guard="missing",failExecute,failStatementClose,failResultClose,denyPayloadGroup;
        int denyPayloadColumn;
        CatalogFixture(List<String> names){this.names=List.copyOf(names);}
        List<RuntimeCompatibility.Namespace> namespaces(){return java.util.stream.IntStream.range(0,names.size()).mapToObj(i->new RuntimeCompatibility.Namespace(names.get(i),1001L+i)).toList();}
        long namespace(String name){return 1001L+names.indexOf(name);}
        long type(int index,String name){return 10000L+index*100+fixtureTypes().stream().map(TypeFixture::name).toList().indexOf(name);}
        long table(int index,String name){return 20000L+index*100+List.of("a_auth_user","a_auth_session","a_runtime_publication","a_runtime_site_publication").indexOf(name);}
        long resolvedType(int index,String value){if(value.startsWith("s."))return type(index,value.substring(2));return switch(value){case "pg_catalog.bool"->16;case "pg_catalog.bytea"->17;case "pg_catalog.int8"->20;case "pg_catalog.int2"->21;case "pg_catalog.int4"->23;case "pg_catalog.text"->25;case "pg_catalog.varchar"->1043;case "pg_catalog.timestamptz"->1184;case "pg_catalog.uuid"->2950;default->throw new AssertionError(value);};}
        String jsonTypes(int index,List<?> values)throws Exception{var out=new ArrayList<Long>();for(var item:values)out.add(item instanceof Number number?number.longValue():type(index,item.toString().substring(2)));return new ObjectMapper().writeValueAsString(out);}
        List<Object[]> routines(int index)throws Exception{
            long ns=1001L+index;var values=new ArrayList<Object[]>();
            values.add(new Object[]{ns,40000L+index*100+0,"a_runtime_contract","f","sql","i",false,false,false,0L,0,true,0,0,null,null,jsonTypes(index,List.of()),null,null,25L,false,49,49,"SELECT 'typeser-v2/0.1/storage-1/runtime-1'::text"});
            values.add(new Object[]{ns,40000L+index*100+1,"a_configuration_is_published","f","sql","s",false,false,false,0L,0,true,0,0,null,null,jsonTypes(index,List.of()),null,null,16L,true,null,null,null});
            values.add(new Object[]{ns,40000L+index*100+2,"a_call_dba","p","plpgsql","v",false,false,false,0L,0,true,8,8,9,9,jsonTypes(index,List.of(21,23,1043,1043,1043,1043,1043,1043)),jsonTypes(index,List.of(21,23,1043,1043,1043,1043,1043,1043,3802)),"[\"i\",\"i\",\"i\",\"i\",\"i\",\"i\",\"i\",\"i\",\"o\"]",null,false,null,null,null});
            values.add(new Object[]{ns,40000L+index*100+3,"a_check_browser_user","p","plpgsql","v",false,false,false,0L,0,true,3,3,4,4,jsonTypes(index,List.of("s.a_ctx","s.a_result","s.a_auth_user_uuid")),jsonTypes(index,List.of("s.a_ctx","s.a_result","s.a_auth_user_uuid","s.a_ctx")),"[\"i\",\"b\",\"i\",\"o\"]",null,false,null,null,null});
            return values;
        }
        String key(String sql){
            if(sql.contains("LEFT JOIN pg_catalog.pg_proc p"))return "guard";
            if(sql.contains("FROM pg_catalog.pg_type t"))return "types";
            if(sql.contains("FROM pg_catalog.pg_enum"))return "enums";
            if(sql.contains("FROM pg_catalog.pg_class WHERE"))return "relations";
            if(sql.contains("FROM pg_catalog.pg_attribute WHERE"))return "attributes";
            if(sql.contains("k.contype='p'"))return "keys";
            if(sql.contains("FROM pg_catalog.pg_proc p"))return "routines";
            if(sql.contains("carrier.actual_oid"))return "publication";
            if(sql.startsWith("SELECT tableoid::bigint,id::uuid"))return "administrator";
            return null;
        }
        boolean handles(String sql){return key(sql)!=null;}
        PreparedStatement prepare(String sql)throws Exception{
            String key=key(sql);assertThat(key).isNotNull();prepared.add(key);sqls.add(sql);
            assertThat(sql.stripLeading()).startsWith("SELECT ");
            assertThat(sql).doesNotContainPattern("(?i)\\b(CREATE|DROP|INSERT|UPDATE|DELETE|GRANT|COMMIT|SET\\s+ROLE|CALL)\\b");
            var statement=mock(PreparedStatement.class);statements.add(statement);var params=new HashMap<Integer,Object>();var max=new int[]{0};
            doAnswer(call->{assertThat(call.getArgument(0,Integer.class)).isBetween(1,5);return null;}).when(statement).setQueryTimeout(anyInt());
            doAnswer(call->{max[0]=call.getArgument(0);return null;}).when(statement).setMaxRows(anyInt());
            doAnswer(call->{assertThat(call.getArgument(0,Integer.class)).isEqualTo(64);return null;}).when(statement).setFetchSize(anyInt());
            doAnswer(call->{params.put(call.getArgument(0),call.getArgument(1));return null;}).when(statement).setString(anyInt(),anyString());
            doAnswer(call->{params.put(call.getArgument(0),call.getArgument(1));return null;}).when(statement).setInt(anyInt(),anyInt());
            when(statement.executeQuery()).thenAnswer(call->{
                executed.add(key);if(key.equals(failExecute))throw new SQLException("SYNTHETIC-PRIVATE","08006");
                int expected=switch(key){case "types"->12*names.size()+1;case "enums"->fixtureEnums().values().stream().mapToInt(List::size).sum()*names.size()+1;case "relations","keys","routines"->4*names.size()+1;case "attributes"->29*names.size()+1;default->2;};
                assertThat(max[0]).isEqualTo(expected);assertThat(params.values()).contains(expected);
                if(key.equals("administrator"))assertThat(params.get(1)).isEqualTo("1@localhost");
                var rows=data(key,sql);if(edits.containsKey(key))rows=edits.get(key).apply(rows);
                return result(key,rows);
            });
            if(key.equals(failStatementClose))doThrow(new SQLException("PRIVATE close","08006")).when(statement).close();
            return statement;
        }
        List<Object[]> data(String key,String sql)throws Exception{
            var rows=new ArrayList<Object[]>();
            if(key.equals("guard")){
                if(guard.equals("no_namespace"))return rows;
                var row=new Object[26];row[0]=names.getFirst();row[1]=1001L;
                if(!guard.equals("missing")){
                    System.arraycopy(routines(0).getFirst(),0,row,2,24);
                    if(guard.equals("foreign")){String body="SELECT 'other-runtime'::text";row[23]=body.length();row[24]=body.length();row[25]=body;}
                    if(guard.equals("invalid"))row[2+6]=true;
                }
                rows.add(row);if(guard.equals("duplicate"))rows.add(row.clone());return rows;
            }
            for(int index=0;index<names.size();index++){
                long ns=1001L+index;String name=names.get(index);
                switch(key){
                    case "types"->{for(var value:fixtureTypes()){var expression=value.expression();rows.add(new Object[]{ns,type(index,value.name()),value.name(),value.kind(),true,value.base(),value.kind().equals("c")?50000L+index:0L,-1,value.notNull(),expression!=null,expression==null?null:expression.length(),expression==null?null:expression.length(),expression,value.checks(),true});}}
                    case "enums"->{for(var value:fixtureEnums().entrySet()){int order=0;for(String label:value.getValue())rows.add(new Object[]{type(index,value.getKey()),label,(double)++order});}}
                    case "relations"->{for(String table:List.of("a_auth_user","a_auth_session","a_runtime_publication","a_runtime_site_publication"))rows.add(new Object[]{ns,table(index,table),table,"r","p",false,false,table.startsWith("a_auth_"),false});}
                    case "attributes"->{for(var column:fixtureColumns())rows.add(new Object[]{table(index,column.table()),column.ordinal(),column.name(),resolvedType(index,column.type()),column.modifier(),column.notNull(),0,false,"",""});}
                    case "keys"->{for(String table:List.of("a_auth_user","a_auth_session","a_runtime_publication","a_runtime_site_publication"))rows.add(new Object[]{table(index,table),true,false,false,1,1,30000L+rows.size(),true,true,true,true,1,1,true,true});}
                    case "routines"->rows.addAll(routines(index));
                    case "publication"->{if(sql.contains("\""+name+"\".")){long id=table(index,"a_runtime_publication");rows.add(published.contains(name)?new Object[]{id,true,id,true,7L}:new Object[]{id,false,null,null,null});}}
                    case "administrator"->{if(sql.contains("\""+name+"\"."))rows.add(new Object[]{table(index,"a_auth_user"),administrator,"1@localhost",true});}
                    default->throw new AssertionError(key);
                }
            }return rows;
        }
        ResultSet result(String key,List<Object[]> values)throws SQLException{
            var result=mock(ResultSet.class);results.add(result);var cursor=new int[]{-1};var last=new Object[]{null};
            when(result.next()).thenAnswer(call->++cursor[0]<values.size());
            when(result.wasNull()).thenAnswer(call->last[0]==null);
            when(result.getString(anyInt())).thenAnswer(call->{int column=call.getArgument(0);if(key.equals(denyPayloadGroup)&&column==denyPayloadColumn)throw new AssertionError("Oversized payload fetched");last[0]=values.get(cursor[0])[column-1];return last[0]==null?null:last[0].toString();});
            when(result.getLong(anyInt())).thenAnswer(call->{last[0]=values.get(cursor[0])[call.getArgument(0,Integer.class)-1];return last[0]==null?0L:((Number)last[0]).longValue();});
            when(result.getInt(anyInt())).thenAnswer(call->{last[0]=values.get(cursor[0])[call.getArgument(0,Integer.class)-1];return last[0]==null?0:((Number)last[0]).intValue();});
            when(result.getDouble(anyInt())).thenAnswer(call->{last[0]=values.get(cursor[0])[call.getArgument(0,Integer.class)-1];return last[0]==null?0D:((Number)last[0]).doubleValue();});
            when(result.getBoolean(anyInt())).thenAnswer(call->{last[0]=values.get(cursor[0])[call.getArgument(0,Integer.class)-1];return last[0]!=null&&(Boolean)last[0];});
            when(result.getObject(anyInt())).thenAnswer(call->{last[0]=values.get(cursor[0])[call.getArgument(0,Integer.class)-1];return last[0];});
            when(result.getObject(anyInt(),eq(UUID.class))).thenAnswer(call->{last[0]=values.get(cursor[0])[call.getArgument(0,Integer.class)-1];return UUID.class.cast(last[0]);});
            if(key.equals(failResultClose))doThrow(new SQLException("PRIVATE result close","08006")).when(result).close();
            return result;
        }
        Connection connection()throws Exception{var connection=mock(Connection.class);when(connection.prepareStatement(anyString())).thenAnswer(call->prepare(call.getArgument(0)));return connection;}
        void closed()throws SQLException{for(var item:statements)verify(item).close();for(var item:results)verify(item).close();}
    }
    private ExistingDatabasePreflight.ObservationBudget budget(List<RuntimeCompatibility.Namespace> namespaces){
        var budget=new ExistingDatabasePreflight.ObservationBudget(System::nanoTime,true);
        for(int i=0;i<11;i++)budget.beginQuery();budget.beginCompatibility(namespaces.size());
        for(var namespace:namespaces){budget.row();budget.text(namespace.name(),63,252,true);}return budget;
    }
    private RuntimeCompatibility.CollectionResult collect(CatalogFixture fixture)throws Exception{return RuntimeCompatibility.collect(fixture.connection(),fixture.namespaces(),budget(fixture.namespaces()));}
    private void refuses(CatalogFixture fixture,String reason)throws Exception{assertThat(collect(fixture)).isEqualTo(new RuntimeCompatibility.Rejected(reason));fixture.closed();}
    private UnaryOperator<List<Object[]>> change(int row,int column,Object value){return rows->{var copy=new ArrayList<Object[]>();for(var item:rows)copy.add(item.clone());copy.get(row)[column-1]=value;return copy;};}
    @ParameterizedTest @ValueSource(ints={1,9,10})
    void finiteUnpublishedAndMixedSchemasStayInOneBudgetWithoutUserBundleOrWitness(int count)throws Exception{
        var names=count==1?List.of("empty"):java.util.stream.IntStream.rangeClosed(1,count).mapToObj(i->"schema"+i).toList();
        var f=new CatalogFixture(names);if(count>1)f.published.add("schema2");
        var connection=f.connection();var budget=budget(f.namespaces());var result=RuntimeCompatibility.collect(connection,f.namespaces(),budget);
        assertThat(result).isInstanceOf(RuntimeCompatibility.Matched.class);var report=((RuntimeCompatibility.Matched)result).report();
        assertThat(report.schemas()).hasSize(count);assertThat(report.schemas().getFirst().publication()).isEqualTo(new RuntimeCompatibility.Unpublished(f.administrator));
        assertThat(budget.statements()).isEqualTo(17+count+(count>1?count-1:count));
        assertThat(budget.chargedBytes()).isLessThan(524288);f.closed();
        verify(connection,never()).close();verify(connection,never()).commit();verify(connection,never()).rollback();verify(connection,never()).setAutoCommit(anyBoolean());
        assertThat(f.sqls).allMatch(sql->!sql.contains("app_user")&&!sql.contains("CALL ")&&!sql.contains("a_runtime_contract()"));
        assertThatThrownBy(()->report.schemas().clear()).isInstanceOf(UnsupportedOperationException.class);
    }
    @Test void enumLimitIncludesOneSentinelInBothCatalogGuards() throws Exception {
        int expected = fixtureEnums().values().stream().mapToInt(List::size).sum();
        assertThat(expected).isEqualTo(45);
        assertThat(fixtureEnums().get("a_type_typ")).hasSize(21).endsWith("md_exchange_plan", "md_chart_of_accounts", "md_accounting_register");
        for (int count : new int[]{1, 9, 10, 96, 97, 99})
            assertThat(RuntimeCompatibility.enumRowLimit(count)).isEqualTo(expected * count + 1);
        assertThatThrownBy(() -> RuntimeCompatibility.enumRowLimit(0)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> RuntimeCompatibility.enumRowLimit(Integer.MAX_VALUE)).isInstanceOf(ArithmeticException.class);
        var connection = mock(Connection.class);
        var statement = mock(PreparedStatement.class);
        when(connection.prepareStatement("SELECT 1")).thenReturn(statement);
        var b = budget(List.of(new RuntimeCompatibility.Namespace("empty", 1001)));
        try (var result = ExistingDatabasePreflight.compatibleQuery(connection,b,"SELECT 1",4456)) {
            assertThat(result).isSameAs(statement);
            verify(statement).setMaxRows(4456);
        }
        for (int invalid : new int[]{0, -1, 4457})
            assertThatThrownBy(() -> ExistingDatabasePreflight.compatibleQuery(connection,b,"SELECT 1",invalid))
                    .isInstanceOf(IllegalArgumentException.class).hasMessage("Bounded row limit required");
        verify(connection, times(1)).prepareStatement(anyString());
    }

    @Test void rejectsOldOrReorderedStorageAndSolutionOnlyExtension() throws Exception {
        var old = new CatalogFixture(List.of("empty"));
        old.edits.put("enums",rows -> rows.stream().filter(row -> !"md_exchange_plan".equals(row[1])).toList());
        refuses(old,"runtime_shape_incompatible");
        var released = new CatalogFixture(List.of("empty"));
        released.edits.put("enums",rows -> rows.stream().filter(row ->
                !"md_chart_of_accounts".equals(row[1]) && !"md_accounting_register".equals(row[1])).toList());
        refuses(released,"runtime_shape_incompatible");
        var renamed = new CatalogFixture(List.of("empty"));
        renamed.edits.put("enums",rows -> {
            for (var row : rows) if ("md_accounting_register".equals(row[1])) row[1]="unexpected";
            return rows;
        });
        refuses(renamed,"runtime_shape_incompatible");
        var reordered = new CatalogFixture(List.of("empty"));
        reordered.edits.put("enums",rows -> {
            var values = rows.stream().filter(r -> r[0].equals(reordered.type(0,"a_type_typ"))).toList();
            values.get(17)[1]="md_exchange_plan";
            values.get(18)[1]="md_independent_info_register";
            return rows;
        });
        refuses(reordered,"runtime_shape_incompatible");
        var extra = new CatalogFixture(List.of("empty"));
        extra.edits.put("enums", rows -> {
            rows.add(new Object[]{extra.type(0,"a_type_typ"),"md_shared_scalar",22D});
            return rows;
        });
        refuses(extra,"observation_limit_exceeded");
    }

    @ParameterizedTest @ValueSource(ints={1,9,10,96,97,99})
    void allUnpublishedExhaustTheBoundedStatementAllowance(int schemas)throws Exception{
        var f=new CatalogFixture(java.util.stream.IntStream.rangeClosed(1,schemas).mapToObj(i->"schema"+i).toList());var connection=f.connection();var budget=budget(f.namespaces());
        var result=RuntimeCompatibility.collect(connection,f.namespaces(),budget);
        assertThat(result).isInstanceOf(RuntimeCompatibility.Matched.class);
        assertThat(((RuntimeCompatibility.Matched)result).report().schemas()).hasSize(schemas);
        assertThat(budget.statements()).isEqualTo(17+2*schemas);int count=f.prepared.size();
        assertThatThrownBy(()->ExistingDatabasePreflight.compatibleQuery(connection,budget,"SELECT 1",2)).hasMessage("observation_limit_exceeded");assertThat(f.prepared).hasSize(count);f.closed();
    }
    @ParameterizedTest @ValueSource(strings={"types","enums","relations","attributes","keys","routines"})
    void everyCatalogCapUsesItsSentinelWithoutPartialSuccess(String group)throws Exception{
        var f=new CatalogFixture(List.of("empty"));f.edits.put(group,rows->{var output=new ArrayList<Object[]>(rows);output.add(rows.getFirst().clone());return output;});
        refuses(f,"observation_limit_exceeded");
    }
    @ParameterizedTest @ValueSource(strings={"base","typeKind","notNull","checks","enumLabel","columnType","columnModifier","columnNullable","dropped","generated","identity","relationKind","partition","rls","pkValidated","pkKeys","pkIndex","nullScalar","oidShadow"})
    void actualCriticalShapesRefuseKnownDrift(String change)throws Exception{
        var f=new CatalogFixture(List.of("empty"));
        switch(change){
            case "base"->f.edits.put("types",change(0,6,25L));case "typeKind"->f.edits.put("types",change(0,4,"d"));
            case "notNull"->f.edits.put("types",change(0,9,true));case "checks"->f.edits.put("types",change(0,14,1));
            case "enumLabel"->f.edits.put("enums",change(0,2,"obsolete"));case "columnType"->f.edits.put("attributes",change(0,4,2950L));
            case "columnModifier"->f.edits.put("attributes",change(1,5,-1));case "columnNullable"->f.edits.put("attributes",change(0,6,false));
            case "dropped"->f.edits.put("attributes",change(0,8,true));case "generated"->f.edits.put("attributes",change(0,9,"s"));
            case "identity"->f.edits.put("attributes",change(0,10,"a"));case "relationKind"->f.edits.put("relations",change(0,4,"v"));
            case "partition"->f.edits.put("relations",change(0,6,true));case "rls"->f.edits.put("relations",change(0,8,false));
            case "pkValidated"->f.edits.put("keys",change(0,2,false));case "pkKeys"->f.edits.put("keys",change(0,5,2));
            case "pkIndex"->f.edits.put("keys",change(0,10,false));case "nullScalar"->f.edits.put("types",change(0,5,null));
            case "oidShadow"->f.edits.put("types",change(0,1,9999L));default->throw new AssertionError(change);
        }refuses(f,"runtime_shape_incompatible");
    }
    @ParameterizedTest @ValueSource(strings={"missing","duplicate","body","security","config","signature","args","language"})
    void literalMarkerAndRoutineAbiAreNeverInvokedOrRepaired(String issue)throws Exception{
        var f=new CatalogFixture(List.of("empty"));
        switch(issue){
            case "missing"->f.edits.put("routines",rows->rows.stream().filter(row->!row[2].equals("a_runtime_contract")).toList());
            case "duplicate"->f.edits.put("routines",rows->{var output=new ArrayList<>(rows);output.add(0,rows.getFirst().clone());return output;});
            case "body"->f.edits.put("routines",change(0,24,"x".repeat(45)));
            case "security"->f.edits.put("routines",change(0,7,true));case "config"->f.edits.put("routines",change(0,12,false));
            case "signature"->f.edits.put("routines",change(0,20,16L));case "args"->f.edits.put("routines",change(2,17,"[23,23,1043,1043,1043,1043,1043,1043]"));
            case "language"->f.edits.put("routines",change(2,5,"sql"));default->throw new AssertionError(issue);
        }
        var result=collect(f);assertThat(result).isInstanceOf(RuntimeCompatibility.Rejected.class);
        if(issue.equals("missing"))assertThat(result).isEqualTo(new RuntimeCompatibility.Rejected("runtime_contract_missing"));f.closed();
    }
    @ParameterizedTest @ValueSource(strings={"types","routines"})
    void oversizedServerTextRefusesBeforeFetchingThePayload(String group)throws Exception{
        var f=new CatalogFixture(List.of("empty"));f.denyPayloadGroup=group;f.denyPayloadColumn=group.equals("types")?13:24;
        f.edits.put(group,rows->{var copy=new ArrayList<Object[]>();for(var row:rows)copy.add(row.clone());
            var row=copy.getFirst();if(group.equals("types")){row[9]=true;row[10]=257;row[11]=1025;row[12]=null;}else{row[21]=257;row[22]=1025;row[23]=null;}return copy;});
        refuses(f,"observation_limit_exceeded");
    }
    @Test void oversizedArgumentArraysRefuseBeforeJsonRead()throws Exception{
        var f=new CatalogFixture(List.of("empty"));f.edits.put("routines",change(0,14,10));f.denyPayloadGroup="routines";f.denyPayloadColumn=17;refuses(f,"observation_limit_exceeded");
    }
    @ParameterizedTest @ValueSource(strings={"emptyWrongOid","nullOid","rowWrongOid","zero","negative","nullVersion","falseSingleton","carrierPayload","noCarrier","second"})
    void publicationCarrierPreservesAbsenceAndAlwaysPinsTheResolvedOid(String issue)throws Exception{
        var f=new CatalogFixture(List.of("empty"));if(List.of("rowWrongOid","zero","negative","nullVersion","falseSingleton").contains(issue))f.published.add("empty");
        f.edits.put("publication",rows->{var output=new ArrayList<Object[]>();for(var row:rows)output.add(row.clone());var row=output.getFirst();
            switch(issue){case "emptyWrongOid"->row[0]=9999L;case "nullOid"->row[0]=null;case "rowWrongOid"->row[2]=9999L;case "zero"->row[4]=0L;case "negative"->row[4]=-1L;case "nullVersion"->row[4]=null;case "falseSingleton"->row[3]=false;case "carrierPayload"->row[4]=0L;case "noCarrier"->output.clear();case "second"->output.add(row.clone());default->throw new AssertionError(issue);}return output;});
        assertThat(collect(f)).isInstanceOf(RuntimeCompatibility.Rejected.class);f.closed();
    }
    @ParameterizedTest @ValueSource(strings={"undefined","nil","suffix","null","notDba","nullDba","nullEmail","missing","duplicate"})
    void unpublishedRequiresAnActualIndependentAuthUuidAndDba(String issue)throws Exception{
        var f=new CatalogFixture(List.of("empty"));switch(issue){
            case "undefined"->f.administrator=UUID.fromString("00000000-0000-0000-0001-000000000001");
            case "nil"->f.administrator=new UUID(0,0);case "suffix"->f.administrator=UUID.fromString("6c90367b-909a-400e-8ee2-c6b163340002");
            case "null"->f.administrator=null;case "notDba"->f.edits.put("administrator",change(0,4,false));case "nullDba"->f.edits.put("administrator",change(0,4,null));case "nullEmail"->f.edits.put("administrator",change(0,3,null));
            case "missing"->f.edits.put("administrator",rows->List.of());case "duplicate"->f.edits.put("administrator",rows->List.of(rows.getFirst(),rows.getFirst().clone()));default->throw new AssertionError(issue);
        }
        var result=collect(f);assertThat(result).isInstanceOf(RuntimeCompatibility.Rejected.class);
        assertThat(result).isEqualTo(new RuntimeCompatibility.Rejected("unpublished_dba1_required"));f.closed();
    }
    @Test void boundedUnknownDomainDefaultAndMalformedTextNeverBecomeCompatibility()throws Exception{
        var unknown=new CatalogFixture(List.of("empty"));unknown.edits.put("types",rows->{var copy=new ArrayList<Object[]>();for(var row:rows)copy.add(row.clone());copy.get(9)[12]="1";return copy;});refuses(unknown,"runtime_compatibility_unknown");
        var malformed=new CatalogFixture(List.of("empty"));malformed.edits.put("enums",change(0,2,"\uD800"));assertThatThrownBy(()->collect(malformed)).hasMessage("registrations_mismatch");malformed.closed();
    }
    @Test void sharedBytesSubcapUtfAndClockDoNotAcquireASecondAllowance()throws Exception{
        var f=new CatalogFixture(List.of("empty"));var b=new ExistingDatabasePreflight.ObservationBudget(System::nanoTime,true);
        b.text("x".repeat(4194304),4194304,4194304,true);b.beginCompatibility(99);
        assertThatThrownBy(b::row).hasMessage("observation_limit_exceeded");
        var section=new ExistingDatabasePreflight.ObservationBudget(System::nanoTime,true);section.beginCompatibility(1);section.text("x".repeat(524288),524288,524288,true);
        assertThatThrownBy(section::row).hasMessage("observation_limit_exceeded");
        var large=new ExistingDatabasePreflight.ObservationBudget(System::nanoTime,true);
        assertThatThrownBy(()->large.beginCompatibility(100)).hasMessage("observation_limit_exceeded");
        large.beginCompatibility(99);large.text("x".repeat(99*16384),99*16384,99*16384,true);
        assertThatThrownBy(large::row).hasMessage("observation_limit_exceeded");
        var encoding=new ExistingDatabasePreflight.ObservationBudget(System::nanoTime,true);assertThatThrownBy(()->encoding.text("\uD800",1,4,true)).hasMessage("registrations_mismatch");
        var clock=new AtomicLong();var time=new ExistingDatabasePreflight.ObservationBudget(clock::get,true);time.querySeconds();time.querySeconds();assertThat(time.statements()).isZero();clock.set(60_000_000_000L);
        assertThatThrownBy(time::beginQuery).hasMessage("check_timeout");assertThat(time.statements()).isZero();verifyNoInteractions(f.connection());
    }
    @ParameterizedTest @ValueSource(strings={"routines","publication"})
    void resultAndStatementCloseFailuresCannotReturnAMatch(String key)throws Exception{
        var f=new CatalogFixture(List.of("empty"));f.failResultClose=key;
        assertThatThrownBy(()->collect(f)).isInstanceOf(SQLException.class);f.closed();
        var statement=new CatalogFixture(List.of("empty"));statement.failStatementClose=key;
        assertThatThrownBy(()->collect(statement)).isInstanceOf(SQLException.class);statement.closed();
    }
    @ParameterizedTest @ValueSource(strings={"missing","matching","foreign","invalid","duplicate","no_namespace"})
    void writerOnlyAllowsMissingOrMatchingMarkerAndNeverOwnsCallerTransaction(String state)throws Exception{
        var f=new CatalogFixture(List.of("empty"));f.guard=state;var connection=f.connection();
        if(List.of("missing","matching").contains(state))RuntimeCompatibility.requireInstallTransition(connection);
        else assertThatThrownBy(()->RuntimeCompatibility.requireInstallTransition(connection)).hasMessage("runtime_contract_transition_refused");
        assertThat(f.executed).containsExactly("guard");f.closed();
        verify(connection,never()).commit();verify(connection,never()).rollback();verify(connection,never()).close();verify(connection,never()).setAutoCommit(anyBoolean());
    }
    @Test void markerSourceHasOneLiteralDeclarationAndRetainsExistingDomainChecks()throws Exception{
        var sql=Files.readString(Path.of("src/sql/runtime/0400-storage-types.sql"));
        assertThat(sql).contains("CREATE FUNCTION a_runtime_contract() RETURNS text","LANGUAGE sql IMMUTABLE","AS $contract$SELECT 'typeser-v2/0.1/storage-1/runtime-1'::text$contract$;","CREATE DOMAIN pg_temp.a_expected_domain","pg_get_constraintdef");
        assertThat(sql.split("CREATE FUNCTION a_runtime_contract",-1)).hasSize(2);
        assertThat(RuntimeCompatibility.class.getDeclaredFields()).isEmpty();
        var matcher=java.util.regex.Pattern.compile("\\('a_type_typ',\\s*ARRAY\\[(.*?)\\]\\)").matcher(sql);
        assertThat(matcher.find()).isTrue();
        var sqlLabels=java.util.Arrays.stream(matcher.group(1).split(","))
                .map(s->s.trim().replaceAll("^'|'$",""))
                .toList();
        assertThat(sqlLabels).containsExactlyElementsOf(fixtureEnums().get("a_type_typ"));
    }
}

