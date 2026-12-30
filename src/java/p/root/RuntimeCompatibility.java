package p.root;

import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.sql.*;
import java.util.*;

/** Finite catalog observation. No connection owner, installer, admission or bootstrap provenance. */
public final class RuntimeCompatibility {
    private RuntimeCompatibility() {}
    public record Namespace(String name,long oid) {
        public Namespace {if(name==null||!name.matches("[a-z][a-z0-9_]{0,62}")||oid<1||oid>4294967295L)throw new IllegalArgumentException("Invalid namespace identity");}
    }
    public sealed interface PublicationState permits Unpublished,Published {}
    public record Unpublished(UUID dbaRef) implements PublicationState {public Unpublished{Objects.requireNonNull(dbaRef);}}
    public record Published(long version) implements PublicationState {public Published{if(version<1)throw new IllegalArgumentException("Positive publication required");}}
    public record SchemaReport(Namespace namespace,String declaration,PublicationState publication) {
        public SchemaReport{Objects.requireNonNull(namespace);Objects.requireNonNull(declaration);Objects.requireNonNull(publication);}
    }
    public record Report(List<SchemaReport> schemas) {public Report{schemas=List.copyOf(schemas);}}
    sealed interface CollectionResult permits Matched,Rejected {}
    record Matched(Report report) implements CollectionResult {}
    record Rejected(String code) implements CollectionResult {}
    private static final class Invalid extends RuntimeException {
        final String code;Invalid(String code){super(code);this.code=code;}
    }
    private record Type(String name,String kind,long base,boolean notNull,String expression,int checks) {}
    private record Column(String table,int ordinal,String name,String type,int modifier,boolean notNull) {}
    private static final class Schema {
        final Namespace namespace;
        final Map<String,Long> types=new HashMap<>(),tables=new HashMap<>();
        Schema(Namespace namespace){this.namespace=namespace;}
    }
    private record Routine(String name,String kind,String language,String volatility,boolean security,boolean strict,
                           boolean returnsSet,long variadic,int defaults,boolean configNull,int nargs,
                           List<Long> inputs,List<Long> all,List<String> modes,Long result,boolean sqlBody,
                           String source,List<String> texts) {}

    private static String declaration(){return "typeser-v2/0.1/storage-1/runtime-1";}
    private static String markerBody(){return "SELECT 'typeser-v2/0.1/storage-1/runtime-1'::text";}
    private static Invalid shape(){return new Invalid("runtime_shape_incompatible");}
    private static void require(boolean value){if(!value)throw shape();}
    private static long number(ResultSet rows,int column)throws SQLException {long value=rows.getLong(column);if(rows.wasNull())throw shape();return value;}
    private static long oid(ResultSet rows,int column)throws SQLException {long value=number(rows,column);require(value>0&&value<=4294967295L);return value;}
    private static boolean flag(ResultSet rows,int column)throws SQLException {boolean value=rows.getBoolean(column);if(rows.wasNull())throw shape();return value;}
    private static Integer nullableInt(ResultSet rows,int column)throws SQLException {int value=rows.getInt(column);return rows.wasNull()?null:value;}
    private static String text(ResultSet rows,int column,int points,int bytes,boolean required)throws SQLException {
        String value=rows.getString(column);if(required&&value==null)throw shape();ExistingDatabasePreflight.utf8Bytes(value,points,bytes,required);return value;
    }
    private static String captured(ResultSet rows,int column,int points,int bytes,ExistingDatabasePreflight.ObservationBudget budget)throws SQLException {
        return budget.text(text(rows,column,points,bytes,true),points,bytes,true);
    }
    private static void row(int count,int allowed,ExistingDatabasePreflight.ObservationBudget budget){if(count>allowed)throw new Invalid("observation_limit_exceeded");budget.row();}
    private static String ids(Collection<Long> ids){return "{"+String.join(",",ids.stream().sorted().map(value->{require(value>0&&value<=4294967295L);return value.toString();}).toList())+"}";}
    private static String names(Collection<String> names){return "{"+String.join(",",names)+"}";}
    private static List<String> tableNames(){return List.of("a_auth_user","a_auth_session","a_runtime_publication","a_runtime_site_publication");}
    private static List<String> routineNames(){return List.of("a_runtime_contract","a_configuration_is_published","a_call_dba","a_check_browser_user");}
    private static List<Type> types(){return List.of(
        new Type("a_request_mode_enum","e",0,false,null,0),new Type("a_auth_vendor_enum","e",0,false,null,0),
        new Type("a_type_typ","e",0,false,null,0),new Type("a_t_typ","e",0,false,null,0),new Type("a_attr_typ","e",0,false,null,0),
        new Type("a_table_id_domain","d",25,false,null,1),new Type("a_auth_user_uuid","d",2950,false,null,1),
        new Type("a_session_uuid","d",2950,false,null,1),new Type("a_site_ref","d",2950,false,null,0),
        new Type("a_auth_version","d",23,true,"0",0),new Type("a_ctx","c",0,false,null,0),new Type("a_result","c",0,false,null,0));}
    private static Map<String,List<String>> labels(){return Map.of(
        "a_request_mode_enum",List.of("www","auth","dba","dev","corp"),
        "a_auth_vendor_enum",List.of("google","apple","microsoft","debug"),
        "a_type_typ",List.of("md_boolean","md_number","md_string","md_temporal","md_ref_union","md_scalar_ref_union","md_memory_object","md_site","md_catalog","md_document","md_enum","md_characteristic_type_plan","md_settings","md_info_register","md_accumulation_register","md_turnover_register","md_blob","md_independent_info_register","md_exchange_plan","md_chart_of_accounts","md_accounting_register"),
        "a_t_typ",List.of("d","f","u","s","c","r","t"),"a_attr_typ",List.of("s","a","e","t","d","i","r","q"));}
    private static List<Column> columns(){return List.of(
        new Column("a_auth_user",1,"id","a_auth_user_uuid",-1,true),new Column("a_auth_user",2,"email","varchar",258,false),
        new Column("a_auth_user",3,"auth_vendor","a_auth_vendor_enum",-1,false),new Column("a_auth_user",4,"auth_subject","varchar",259,false),
        new Column("a_auth_user",5,"refresh_token","text",-1,false),new Column("a_auth_user",6,"name_from_vendor","text",-1,true),
        new Column("a_auth_user",7,"picture_from_vendor","text",-1,false),new Column("a_auth_user",8,"refreshed","timestamptz",-1,false),
        new Column("a_auth_user",9,"version","a_auth_version",-1,true),new Column("a_auth_user",10,"dba","bool",-1,false),
        new Column("a_auth_user",11,"corp","bool",-1,false),new Column("a_auth_user",12,"dev","bool",-1,false),new Column("a_auth_user",13,"debug","bool",-1,false),
        new Column("a_auth_session",1,"id","a_session_uuid",-1,true),new Column("a_auth_session",2,"owner","a_auth_user_uuid",-1,true),
        new Column("a_auth_session",3,"site_id","int2",-1,true),new Column("a_auth_session",4,"token_hash","bytea",-1,false),
        new Column("a_auth_session",5,"bootstrap_hash","bytea",-1,false),new Column("a_auth_session",6,"bootstrap_expire","timestamptz",-1,false),
        new Column("a_auth_session",7,"expire","timestamptz",-1,true),new Column("a_auth_session",8,"version","a_auth_version",-1,true),
        new Column("a_runtime_publication",1,"singleton","bool",-1,true),new Column("a_runtime_publication",2,"pg_version","int8",-1,true),
        new Column("a_runtime_site_publication",1,"entry_point_id","int4",-1,true),new Column("a_runtime_site_publication",2,"deploy_version","int8",-1,true),
        new Column("a_runtime_site_publication",3,"deployed_pg_version","int8",-1,true),new Column("a_runtime_site_publication",4,"bundle_id","uuid",-1,true),
        new Column("a_runtime_site_publication",5,"published_at","timestamptz",-1,false),new Column("a_runtime_site_publication",6,"git_sha","text",-1,false));}
    private static long columnType(Schema schema,String name){if(schema.types.containsKey(name))return schema.types.get(name);return switch(name){
        case "bool"->16;case "bytea"->17;case "int8"->20;case "int2"->21;case "int4"->23;case "text"->25;case "varchar"->1043;case "timestamptz"->1184;case "uuid"->2950;default->throw shape();};}
    private static Schema schema(Map<Long,Schema> schemas,long oid){var result=schemas.get(oid);require(result!=null);return result;}
    private static Schema relation(Map<Long,Schema> schemas,long oid){return schemas.values().stream().filter(item->item.tables.containsValue(oid)).findFirst().orElseThrow(RuntimeCompatibility::shape);}
    private static String table(Schema schema,long oid){return schema.tables.entrySet().stream().filter(item->item.getValue()==oid).map(Map.Entry::getKey).findFirst().orElseThrow(RuntimeCompatibility::shape);}

    static CollectionResult collect(Connection connection,List<Namespace> namespaces,ExistingDatabasePreflight.ObservationBudget budget)throws SQLException {
        Objects.requireNonNull(connection);Objects.requireNonNull(budget);
        try {
            require(!namespaces.isEmpty()&&namespaces.size()<=EntitySchema.maxLocalNumber());var schemas=new LinkedHashMap<Long,Schema>();var unique=new HashSet<String>();
            for(var namespace:namespaces){require(unique.add(namespace.name())&&schemas.put(namespace.oid(),new Schema(namespace))==null);}
            readTypes(connection,schemas,budget);readEnums(connection,schemas,budget);readRelations(connection,schemas,budget);
            readColumns(connection,schemas,budget);readKeys(connection,schemas,budget);readRoutines(connection,schemas,budget);
            var reports=new ArrayList<SchemaReport>();
            for(var value:schemas.values()){var state=publication(connection,value,budget);reports.add(new SchemaReport(value.namespace,declaration(),state));}
            return new Matched(new Report(reports));
        }catch(Invalid error){return new Rejected(error.code);}
    }
    private static void readTypes(Connection connection,Map<Long,Schema> schemas,ExistingDatabasePreflight.ObservationBudget budget)throws SQLException {
        String sql="""
                SELECT t.typnamespace::bigint,t.oid::bigint,t.typname,t.typtype::text,t.typisdefined,
                       t.typbasetype::bigint,t.typrelid::bigint,t.typtypmod,t.typnotnull,
                       (t.typdefaultbin IS NOT NULL OR t.typdefault IS NOT NULL),pg_catalog.char_length(d.expr),pg_catalog.octet_length(d.expr),
                       CASE WHEN pg_catalog.char_length(d.expr)<=256 AND pg_catalog.octet_length(d.expr)<=1024 THEN d.expr END,
                       k.check_count,k.checks_validated
                FROM pg_catalog.pg_type t
                CROSS JOIN LATERAL (SELECT pg_catalog.pg_get_expr(t.typdefaultbin,0) AS expr) d
                CROSS JOIN LATERAL (SELECT pg_catalog.count(*)::integer AS check_count,coalesce(pg_catalog.bool_and(c.convalidated),true) AS checks_validated
                    FROM (SELECT convalidated FROM pg_catalog.pg_constraint WHERE contypid=t.oid AND contype='c' LIMIT 2) c) k
                WHERE t.typnamespace=ANY(?::oid[]) AND t.typname=ANY(?::text[])
                ORDER BY t.typnamespace,t.typname,t.oid LIMIT ?
                """;
        var expected=types();int allowed=12*schemas.size(),count=0;
        try(var statement=ExistingDatabasePreflight.compatibleQuery(connection,budget,sql,allowed+1)){
            statement.setString(1,ids(schemas.keySet()));statement.setString(2,names(expected.stream().map(Type::name).toList()));statement.setInt(3,allowed+1);
            try(var rows=statement.executeQuery()){while(rows.next()){
                row(++count,allowed,budget);var target=schema(schemas,oid(rows,1));long type=oid(rows,2);var name=captured(rows,3,63,252,budget);
                var specification=expected.stream().filter(item->item.name().equals(name)).findFirst().orElseThrow(RuntimeCompatibility::shape);
                require(target.types.putIfAbsent(name,type)==null);require(specification.kind().equals(captured(rows,4,1,1,budget))&&flag(rows,5));
                require(number(rows,6)==specification.base());long rel=number(rows,7);require(specification.kind().equals("c")?rel>0:rel==0);
                require(number(rows,8)==-1&&flag(rows,9)==specification.notNull());boolean hasDefault=flag(rows,10);String expression=null;
                if(hasDefault){long points=number(rows,11),bytes=number(rows,12);if(points>256||bytes>1024)throw new Invalid("observation_limit_exceeded");require(points>=0&&bytes>=0);expression=captured(rows,13,256,1024,budget);require(expression.codePointCount(0,expression.length())==points&&ExistingDatabasePreflight.utf8Bytes(expression,256,1024,true)==bytes);}
                else require(rows.getObject(11)==null&&rows.getObject(12)==null&&rows.getObject(13)==null);
                if(!Objects.equals(specification.expression(),expression)||hasDefault!=(specification.expression()!=null))throw new Invalid("runtime_compatibility_unknown");
                require(number(rows,14)==specification.checks()&&flag(rows,15));
            }}
        }require(count==allowed);for(var target:schemas.values())require(target.types.size()==12);
    }
    /** Maximum rows including the sentinel, for the ordinary runtime catalog only. */
    static int enumRowLimit(int schemas) {
        if (schemas < 1) throw new IllegalArgumentException("Positive schema count required");
        int count = labels().values().stream().mapToInt(List::size).reduce(0, Math::addExact);
        return Math.addExact(Math.multiplyExact(schemas, count), 1);
    }

    private static void readEnums(Connection connection,Map<Long,Schema> schemas,ExistingDatabasePreflight.ObservationBudget budget)throws SQLException {
        var expected=labels();var wanted=new HashMap<Long,List<String>>();for(var target:schemas.values())for(var item:expected.entrySet())wanted.put(target.types.get(item.getKey()),item.getValue());
        var actual=new HashMap<Long,List<String>>();int allowed=enumRowLimit(schemas.size())-1,count=0;
        try(var statement=ExistingDatabasePreflight.compatibleQuery(connection,budget,"SELECT enumtypid::bigint,enumlabel,enumsortorder FROM pg_catalog.pg_enum WHERE enumtypid=ANY(?::oid[]) ORDER BY enumtypid,enumsortorder LIMIT ?",allowed+1)){
            statement.setString(1,ids(wanted.keySet()));statement.setInt(2,allowed+1);
            try(var rows=statement.executeQuery()){while(rows.next()){
                row(++count,allowed,budget);long type=oid(rows,1);require(wanted.containsKey(type));var label=captured(rows,2,63,252,budget);
                double order=rows.getDouble(3);require(!rows.wasNull()&&Double.isFinite(order));actual.computeIfAbsent(type,key->new ArrayList<>()).add(label);
            }}
        }require(actual.equals(wanted));
    }
    private static void readRelations(Connection connection,Map<Long,Schema> schemas,ExistingDatabasePreflight.ObservationBudget budget)throws SQLException {
        int allowed=4*schemas.size(),count=0;String sql="SELECT relnamespace::bigint,oid::bigint,relname,relkind::text,relpersistence::text,relispartition,relhassubclass,relrowsecurity,relforcerowsecurity FROM pg_catalog.pg_class WHERE relnamespace=ANY(?::oid[]) AND relname=ANY(?::text[]) ORDER BY relnamespace,relname,oid LIMIT ?";
        try(var statement=ExistingDatabasePreflight.compatibleQuery(connection,budget,sql,allowed+1)){
            statement.setString(1,ids(schemas.keySet()));statement.setString(2,names(tableNames()));statement.setInt(3,allowed+1);
            try(var rows=statement.executeQuery()){while(rows.next()){
                row(++count,allowed,budget);var target=schema(schemas,oid(rows,1));long relation=oid(rows,2);String name=captured(rows,3,63,252,budget);
                require(tableNames().contains(name)&&target.tables.putIfAbsent(name,relation)==null);
                require("r".equals(captured(rows,4,1,1,budget))&&"p".equals(captured(rows,5,1,1,budget))&&!flag(rows,6)&&!flag(rows,7));
                require(flag(rows,8)==name.startsWith("a_auth_")&&!flag(rows,9));
            }}
        }require(count==allowed);for(var target:schemas.values())require(target.tables.size()==4);
    }
    private static Collection<Long> relationIds(Map<Long,Schema> schemas){return schemas.values().stream().flatMap(value->value.tables.values().stream()).toList();}
    private static void readColumns(Connection connection,Map<Long,Schema> schemas,ExistingDatabasePreflight.ObservationBudget budget)throws SQLException {
        int allowed=29*schemas.size(),count=0;var seen=new HashSet<String>();var expected=columns();
        String sql="SELECT attrelid::bigint,attnum,attname,atttypid::bigint,atttypmod,attnotnull,attndims,attisdropped,attgenerated::text,attidentity::text FROM pg_catalog.pg_attribute WHERE attrelid=ANY(?::oid[]) AND attnum>0 ORDER BY attrelid,attnum LIMIT ?";
        try(var statement=ExistingDatabasePreflight.compatibleQuery(connection,budget,sql,allowed+1)){
            statement.setString(1,ids(relationIds(schemas)));statement.setInt(2,allowed+1);
            try(var rows=statement.executeQuery()){while(rows.next()){
                row(++count,allowed,budget);long relation=oid(rows,1),ordinal=number(rows,2);var target=relation(schemas,relation);String table=table(target,relation);
                require(seen.add(relation+":"+ordinal));var column=expected.stream().filter(item->item.table().equals(table)&&item.ordinal()==ordinal).findFirst().orElseThrow(RuntimeCompatibility::shape);
                require(column.name().equals(captured(rows,3,63,252,budget))&&oid(rows,4)==columnType(target,column.type()));
                require(number(rows,5)==column.modifier()&&flag(rows,6)==column.notNull()&&number(rows,7)==0&&!flag(rows,8));
                require("".equals(captured(rows,9,1,1,budget))&&"".equals(captured(rows,10,1,1,budget)));
            }}
        }require(count==allowed);
    }
    private static void readKeys(Connection connection,Map<Long,Schema> schemas,ExistingDatabasePreflight.ObservationBudget budget)throws SQLException {
        int allowed=4*schemas.size(),count=0;var seen=new HashSet<Long>();String sql="""
                SELECT k.conrelid::bigint,k.convalidated,k.condeferrable,k.condeferred,pg_catalog.cardinality(k.conkey),
                       CASE WHEN pg_catalog.cardinality(k.conkey)=1 THEN k.conkey[1] END,k.conindid::bigint,
                       i.indisprimary,i.indisunique,i.indisvalid,i.indisready,i.indnkeyatts,i.indnatts,i.indpred IS NULL,i.indexprs IS NULL
                FROM pg_catalog.pg_constraint k JOIN pg_catalog.pg_index i ON i.indexrelid=k.conindid
                WHERE k.contype='p' AND k.conrelid=ANY(?::oid[]) ORDER BY k.conrelid,k.oid LIMIT ?
                """;
        try(var statement=ExistingDatabasePreflight.compatibleQuery(connection,budget,sql,allowed+1)){
            statement.setString(1,ids(relationIds(schemas)));statement.setInt(2,allowed+1);
            try(var rows=statement.executeQuery()){while(rows.next()){
                row(++count,allowed,budget);long relation=oid(rows,1);require(relationIds(schemas).contains(relation)&&seen.add(relation));
                require(flag(rows,2)&&!flag(rows,3)&&!flag(rows,4)&&number(rows,5)==1&&number(rows,6)==1);oid(rows,7);
                for(int column=8;column<=11;column++)require(flag(rows,column));require(number(rows,12)==1&&number(rows,13)==1&&flag(rows,14)&&flag(rows,15));
            }}
        }require(count==allowed);
    }
    private static String routineProjection(){return """
            p.pronamespace::bigint,p.oid::bigint,p.proname,p.prokind::text,l.lanname,p.provolatile::text,
            p.prosecdef,p.proisstrict,p.proretset,p.provariadic::bigint,p.pronargdefaults,p.proconfig IS NULL,p.pronargs,
            pg_catalog.cardinality(p.proargtypes::oid[]),pg_catalog.cardinality(p.proallargtypes),pg_catalog.cardinality(p.proargmodes),
            CASE WHEN p.pronargs BETWEEN 0 AND 9 THEN pg_catalog.array_to_json(p.proargtypes::oid[]::bigint[])::text END,
            CASE WHEN pg_catalog.cardinality(p.proallargtypes)<=9 THEN pg_catalog.array_to_json(p.proallargtypes::bigint[])::text END,
            CASE WHEN pg_catalog.cardinality(p.proargmodes)<=9 THEN pg_catalog.array_to_json(p.proargmodes)::text END,
            CASE WHEN p.prokind='f' THEN p.prorettype::bigint END,p.prosqlbody IS NOT NULL,
            CASE WHEN p.proname='a_runtime_contract' THEN pg_catalog.char_length(p.prosrc) END,
            CASE WHEN p.proname='a_runtime_contract' THEN pg_catalog.octet_length(p.prosrc) END,
            CASE WHEN p.proname='a_runtime_contract' AND pg_catalog.char_length(p.prosrc)<=256 AND pg_catalog.octet_length(p.prosrc)<=1024 THEN p.prosrc END
            """;}
    private static <T> List<T> jsonArray(String raw,Integer count,Class<T> type){
        if(count==null){require(raw==null);return null;}if(count<0||count>9)throw new Invalid("observation_limit_exceeded");require(raw!=null);
        try{var tree=new ObjectMapper().enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS).readTree(raw);require(tree.isArray()&&tree.size()==count);var values=new ArrayList<T>();
            for(var value:tree){if(type==Long.class){require(value.isIntegralNumber()&&value.canConvertToLong()&&value.longValue()>0&&value.longValue()<=4294967295L);values.add(type.cast(value.longValue()));}
                else {require(value.isTextual()&&value.textValue().matches("[ibo]"));values.add(type.cast(value.textValue()));}}return List.copyOf(values);
        }catch(Invalid error){throw error;}catch(Exception error){throw shape();}
    }
    private static Routine routine(ResultSet rows,int offset)throws SQLException {
        String name=text(rows,offset+3,63,252,true),kind=text(rows,offset+4,1,1,true),language=text(rows,offset+5,63,252,true),volatility=text(rows,offset+6,1,1,true);
        boolean security=flag(rows,offset+7),strict=flag(rows,offset+8),returnsSet=flag(rows,offset+9);long variadic=number(rows,offset+10);long defaultCount=number(rows,offset+11);require(defaultCount>=0&&defaultCount<=9);int defaults=(int)defaultCount;boolean config=flag(rows,offset+12);long argumentCount=number(rows,offset+13);if(argumentCount<0||argumentCount>9)throw new Invalid("observation_limit_exceeded");int nargs=(int)argumentCount;
        Integer inputs=nullableInt(rows,offset+14),all=nullableInt(rows,offset+15),modes=nullableInt(rows,offset+16);
        for(Integer count:Arrays.asList(inputs,all,modes))if(count!=null&&(count<0||count>9))throw new Invalid("observation_limit_exceeded");
        if(nargs<0||nargs>9)throw new Invalid("observation_limit_exceeded");
        String inputJson=text(rows,offset+17,128,128,true),allJson=text(rows,offset+18,128,128,false),modesJson=text(rows,offset+19,64,64,false);
        for(String json:Arrays.asList(inputJson,allJson,modesJson))if(json!=null)require(json.chars().allMatch(c->c<128));
        Long result=null;if(kind.equals("f"))result=oid(rows,offset+20);else require(rows.getObject(offset+20)==null);boolean body=flag(rows,offset+21);String source=null;
        if(name.equals("a_runtime_contract")){long points=number(rows,offset+22),bytes=number(rows,offset+23);if(points>256||bytes>1024)throw new Invalid("observation_limit_exceeded");require(points>=0&&bytes>=0);source=text(rows,offset+24,256,1024,true);require(source.codePointCount(0,source.length())==points&&ExistingDatabasePreflight.utf8Bytes(source,256,1024,true)==bytes);}
        else require(rows.getObject(offset+22)==null&&rows.getObject(offset+23)==null&&rows.getObject(offset+24)==null);
        var texts=Arrays.asList(name,kind,language,volatility,inputJson,allJson,modesJson,source).stream().filter(Objects::nonNull).toList();
        return new Routine(name,kind,language,volatility,security,strict,returnsSet,variadic,defaults,config,nargs,
                jsonArray(inputJson,inputs,Long.class),jsonArray(allJson,all,Long.class),jsonArray(modesJson,modes,String.class),result,body,source,texts);
    }
    private static boolean common(Routine value){return !value.security()&&!value.strict()&&!value.returnsSet()&&value.variadic()==0&&value.defaults()==0&&value.configNull();}
    private static boolean marker(Routine value){return common(value)&&value.name().equals("a_runtime_contract")&&value.kind().equals("f")&&value.language().equals("sql")&&value.volatility().equals("i")&&value.nargs()==0&&List.of().equals(value.inputs())&&value.all()==null&&value.modes()==null&&Objects.equals(value.result(),25L)&&!value.sqlBody()&&markerBody().equals(value.source());}
    private static void readRoutines(Connection connection,Map<Long,Schema> schemas,ExistingDatabasePreflight.ObservationBudget budget)throws SQLException {
        int allowed=4*schemas.size(),count=0;var seen=new HashSet<String>();
        String sql="SELECT "+routineProjection()+" FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_language l ON l.oid=p.prolang WHERE p.pronamespace=ANY(?::oid[]) AND p.proname=ANY(?::text[]) ORDER BY p.pronamespace,p.proname,p.oid LIMIT ?";
        try(var statement=ExistingDatabasePreflight.compatibleQuery(connection,budget,sql,allowed+1)){
            statement.setString(1,ids(schemas.keySet()));statement.setString(2,names(routineNames()));statement.setInt(3,allowed+1);
            try(var rows=statement.executeQuery()){while(rows.next()){
                row(++count,allowed,budget);var target=schema(schemas,oid(rows,1));oid(rows,2);var value=routine(rows,0);for(String text:value.texts())budget.text(text,256,1024,true);
                if(!routineNames().contains(value.name())||!seen.add(target.namespace.oid()+":"+value.name()))throw new Invalid("runtime_contract_incompatible");
                if(value.name().equals("a_runtime_contract")){if(!marker(value))throw new Invalid("runtime_contract_incompatible");continue;}
                require(common(value));
                if(value.name().equals("a_configuration_is_published"))require(value.kind().equals("f")&&value.language().equals("sql")&&value.volatility().equals("s")&&value.nargs()==0&&List.of().equals(value.inputs())&&value.all()==null&&value.modes()==null&&Objects.equals(value.result(),16L)&&value.sqlBody());
                else {require(value.kind().equals("p")&&value.language().equals("plpgsql")&&value.volatility().equals("v")&&!value.sqlBody());
                    if(value.name().equals("a_call_dba"))require(value.nargs()==8&&value.inputs().equals(List.of(21L,23L,1043L,1043L,1043L,1043L,1043L,1043L))&&Objects.equals(value.all(),List.of(21L,23L,1043L,1043L,1043L,1043L,1043L,1043L,3802L))&&Objects.equals(value.modes(),List.of("i","i","i","i","i","i","i","i","o")));
                    else {long ctx=target.types.get("a_ctx"),result=target.types.get("a_result"),auth=target.types.get("a_auth_user_uuid");require(value.nargs()==3&&Objects.equals(value.inputs(),List.of(ctx,result,auth))&&Objects.equals(value.all(),List.of(ctx,result,auth,ctx))&&Objects.equals(value.modes(),List.of("i","b","i","o")));}}
            }}
        }
        for(var target:schemas.values())if(!seen.contains(target.namespace.oid()+":a_runtime_contract"))throw new Invalid("runtime_contract_missing");require(count==allowed);
    }
    private static String quote(String value){return "\""+value.replace("\"","\"\"")+"\"";}
    private static PublicationState publication(Connection connection,Schema schema,ExistingDatabasePreflight.ObservationBudget budget)throws SQLException {
        String name=quote(schema.namespace.name())+".a_runtime_publication";
        String sql="SELECT carrier.actual_oid,(data.present IS TRUE),data.row_oid,data.singleton,data.pg_version FROM (SELECT pg_catalog.to_regclass(?)::oid::bigint AS actual_oid) carrier LEFT JOIN LATERAL (SELECT true AS present,tableoid::bigint AS row_oid,singleton,pg_version FROM ONLY "+name+" ORDER BY singleton LIMIT 2) data ON true ORDER BY data.singleton LIMIT ?";
        Long version=null;int count=0;
        try(var statement=ExistingDatabasePreflight.compatibleQuery(connection,budget,sql,2)){
            statement.setString(1,name);statement.setInt(2,2);
            try(var rows=statement.executeQuery()){while(rows.next()){
                row(++count,1,budget);require(oid(rows,1)==schema.tables.get("a_runtime_publication"));
                if(flag(rows,2)){require(oid(rows,3)==schema.tables.get("a_runtime_publication")&&flag(rows,4));version=number(rows,5);require(version>0);}
                else require(rows.getObject(3)==null&&rows.getObject(4)==null&&rows.getObject(5)==null);
            }}
        }require(count==1);return version==null?new Unpublished(dba(connection,schema,budget)):new Published(version);
    }
    private static UUID dba(Connection connection,Schema schema,ExistingDatabasePreflight.ObservationBudget budget)throws SQLException {
        int count=0;UUID result=null;String sql="SELECT tableoid::bigint,id::uuid,email,dba FROM ONLY "+quote(schema.namespace.name())+".a_auth_user WHERE email=? ORDER BY id LIMIT ?";
        try(var statement=ExistingDatabasePreflight.compatibleQuery(connection,budget,sql,2)){
            statement.setString(1,"1@localhost");statement.setInt(2,2);
            try(var rows=statement.executeQuery()){while(rows.next()){
                if(++count>1)throw new Invalid("unpublished_dba1_required");budget.row();require(oid(rows,1)==schema.tables.get("a_auth_user"));result=rows.getObject(2,UUID.class);String email=budget.text(text(rows,3,254,1016,false),254,1016,false);boolean allowed=rows.getBoolean(4);boolean missing=rows.wasNull();
                if(result==null||result.equals(new UUID(0,0))||result.equals(UUID.fromString("00000000-0000-0000-0001-000000000001"))||!result.toString().endsWith("0001")||!"1@localhost".equals(email)||missing||!allowed)throw new Invalid("unpublished_dba1_required");
            }}
        }if(count!=1)throw new Invalid("unpublished_dba1_required");return result;
    }
    /** Caller owns lock, transaction and connection. Missing is not proof of fresh bootstrap. */
    static void requireInstallTransition(Connection connection)throws SQLException {
        if(connection.getAutoCommit())throw new IllegalStateException("Runtime installation requires an explicit transaction");
        String sql="SELECT n.nspname,n.oid::bigint,"+routineProjection()+" FROM pg_catalog.pg_namespace n LEFT JOIN pg_catalog.pg_proc p ON p.pronamespace=n.oid AND p.proname=? LEFT JOIN pg_catalog.pg_language l ON l.oid=p.prolang WHERE n.nspname=pg_catalog.current_schema() ORDER BY p.oid LIMIT ?";
        try(var statement=connection.prepareStatement(sql)){
            statement.setQueryTimeout(5);statement.setMaxRows(2);statement.setFetchSize(64);statement.setString(1,"a_runtime_contract");statement.setInt(2,2);
            try(var rows=statement.executeQuery()){
                if(!rows.next())throw shape();String name=text(rows,1,63,252,true);new Namespace(name,oid(rows,2));require(!name.equals("app")&&!name.equals("information_schema")&&!name.startsWith("pg_"));
                long routine=rows.getLong(4);boolean missing=rows.wasNull();if(!missing){require(routine>0&&routine<=4294967295L&&oid(rows,3)==number(rows,2));require(marker(routine(rows,2)));}
                if(rows.next())throw shape();
            }
        }catch(Invalid|IllegalArgumentException|ExistingDatabasePreflight.Refusal error){throw new IllegalStateException("runtime_contract_transition_refused");}
    }
}
