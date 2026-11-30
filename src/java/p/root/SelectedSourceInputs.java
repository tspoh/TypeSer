package p.root;

import java.io.IOException;
import java.nio.file.*;
import java.security.MessageDigest;
import java.util.*;

/** Per-run executable equality, not a second receipt/inventory validator or source writer. */
final class SelectedSourceInputs {
    record Artifact(String path,String sha256) {}
    private final Path root;
    private final List<Path> mutableRoots;
    private final Map<String,String> immutable;
    private final Artifact artifact;
    private final Map<String,String> sqlInputs;

    SelectedSourceInputs(SelectedRuntimeScope scope,Map<String,String> fullInputs,Artifact artifact) {
        root=ApplicationRegistry.physicalProjectRoot(Path.of(scope.request().run().scope().root()));
        this.artifact=Objects.requireNonNull(artifact);
        if(fullInputs.isEmpty()||fullInputs.size()>4096)throw refusal();
        var roots=new ArrayList<Path>();
        for(var relative:scope.authoringRoots()){
            var candidate=relative(relative);
            if(!(candidate.startsWith(Path.of("src")) && candidate.getNameCount()>=2)
                    && !relative.matches("solutions(?:\\.demo)?/[a-z0-9][a-z0-9_-]*"))throw refusal();
            for(var reserved:List.of("src/auth","src/platform","src/java","src/java-resources","src/sql","src/test","src/tooling","src/env.d.ts","src/README.md")){
                var protectedPath=Path.of(reserved);
                if(candidate.startsWith(protectedPath)||protectedPath.startsWith(candidate))throw refusal();
            }
            for(var previous:roots)if(candidate.startsWith(previous)||previous.startsWith(candidate))throw refusal();
            physical(candidate,false);roots.add(candidate);
        }
        mutableRoots=List.copyOf(roots);
        var captured=new LinkedHashMap<String,String>();var paths=new HashSet<Path>();long total=0;
        for(var item:fullInputs.entrySet()){
            var relative=relative(item.getKey());digestShape(item.getValue());
            if(!paths.add(relative)||relative.startsWith(Path.of(".local"))||relative.startsWith(Path.of(".planning")))throw refusal();
            var file=physical(relative,true);
            try{total=Math.addExact(total,Files.size(file));if(total>67108864L)throw refusal();}
            catch(IOException|ArithmeticException error){throw refusal();}
            // Every supplied receipt input is checked at start, including mutable sources.
            if(!digest(file,67108864L).equals(item.getValue()))throw refusal();
            if(scope.manifestFiles().contains(file)||mutableRoots.stream().noneMatch(relative::startsWith))captured.put(item.getKey(),item.getValue());
        }
        if (!captured.containsKey("pom.xml") || scope.manifestFiles().stream()
                .anyMatch(file -> !captured.containsKey(root.relativize(file).toString().replace('\\', '/')))) throw refusal();
        immutable=Map.copyOf(captured);digestShape(artifact.sha256());
        var sql=new TreeMap<String,String>();
        for(var item:immutable.entrySet())if(item.getKey().startsWith("src/sql/runtime/")&&item.getKey().endsWith(".sql")){
            var name=item.getKey().substring("src/sql/runtime/".length());
            if(name.contains("/")||!name.matches("[0-9]{4}-.+\\.sql"))throw refusal();
            sql.put(name,item.getValue());
        }
        int previous=0;
        for(var name:sql.keySet()){int number=Integer.parseInt(name.substring(0,4));if(number<100||number%100!=0||previous!=0&&number!=previous+100)throw refusal();previous=number;}
        sqlInputs=Collections.unmodifiableMap(sql);
        check();
    }

    /** No recursive walk. Reject private names before stat/read, including non-SQL children. */
    void checkSqlInventory(){
        if(sqlInputs.isEmpty())throw refusal();
        var ancestors=new HashSet<Path>();
        var directory=physical(Path.of("src/sql/runtime"),false,ancestors);var names=new TreeSet<String>();
        try(var entries=Files.newDirectoryStream(directory)){
            var children=new ArrayList<Path>();
            for(var entry:entries){var name=entry.getFileName().toString().toLowerCase(Locale.ROOT);
                if(List.of("secrets",".local",".planning",".git","target","node_modules","dist").contains(name))throw refusal();
                children.add(entry);
            }
            for(var entry:children){var relative=root.relativize(entry);physical(relative,false,ancestors);
                if(Files.isRegularFile(entry,LinkOption.NOFOLLOW_LINKS)){
                    if(entry.getFileName().toString().endsWith(".sql"))names.add(entry.getFileName().toString());
                }else if(!Files.isDirectory(entry,LinkOption.NOFOLLOW_LINKS))throw refusal();
            }
        }catch(IOException error){throw refusal();}
        if(!names.equals(sqlInputs.keySet()))throw refusal();
        for(var name:names)if(!digest(physical(Path.of("src/sql/runtime").resolve(name),true,ancestors),67108864L).equals(sqlInputs.get(name)))throw refusal();
    }

    void checkLoadedSql(List<PgRuntimeInstaller.SqlScript> scripts){
        if(scripts==null||!scripts.stream().map(PgRuntimeInstaller.SqlScript::name).toList().equals(new ArrayList<>(sqlInputs.keySet())))throw refusal();
        long total=0;
        for(var script:scripts)try{
            var bytes=java.nio.charset.StandardCharsets.UTF_8.newEncoder().onMalformedInput(java.nio.charset.CodingErrorAction.REPORT)
                .onUnmappableCharacter(java.nio.charset.CodingErrorAction.REPORT).encode(java.nio.CharBuffer.wrap(script.sql()));
            total=Math.addExact(total,bytes.remaining());if(total>67108864L)throw refusal();
            var digest=MessageDigest.getInstance("SHA-256");digest.update(bytes);
            if(!HexFormat.of().formatHex(digest.digest()).equals(sqlInputs.get(script.name())))throw refusal();
        }catch(Exception error){throw refusal();}
    }

    void check(){
        if(!ApplicationRegistry.physicalProjectRoot(root).equals(root))throw refusal();
        var ancestors=new HashSet<Path>();
        for(var relative:mutableRoots)physical(relative,false,ancestors);
        for(var item:immutable.entrySet())if(!digest(physical(relative(item.getKey()),true,ancestors),67108864L).equals(item.getValue()))throw refusal();
        var relative=relative(artifact.path());
        if(mutableRoots.stream().anyMatch(relative::startsWith))throw refusal();
        if(!digest(physical(relative,true,ancestors),268435456L).equals(artifact.sha256()))throw refusal();
    }

    private Path relative(String text){
        if(text==null||text.isBlank()||text.contains("\\")||text.contains(":")||text.startsWith("/")||text.endsWith("/")||text.contains("//"))throw refusal();
        var relative=Path.of(text);
        if(relative.isAbsolute()||!relative.normalize().equals(relative))throw refusal();
        for(var part:relative){var name=part.toString().toLowerCase(Locale.ROOT);if(name.equals(".")||name.equals("..")||List.of("secrets",".git","node_modules","target").contains(name))throw refusal();}
        return relative;
    }

    private Path physical(Path relative,boolean file){
        return physical(relative,file,null);
    }
    private Path physical(Path relative,boolean file,Set<Path> ancestors){
        var current=root;
        try{
            int index=0;
            for(var part:relative){current=current.resolve(part);if(!current.normalize().startsWith(root))throw refusal();
                boolean terminal=++index==relative.getNameCount();
                if(terminal||ancestors==null||!ancestors.contains(current)){
                    if(Files.exists(current,LinkOption.NOFOLLOW_LINKS)){
                        if(!current.toRealPath().equals(current)||Files.isSymbolicLink(current))throw refusal();
                        // Only this pass may reuse ancestors; every terminal real path stays fresh.
                        if(!terminal&&ancestors!=null)ancestors.add(current);
                    }
                }
            }
            if(file&&!Files.isRegularFile(current,LinkOption.NOFOLLOW_LINKS))throw refusal();
            return current;
        }catch(IOException error){throw refusal();}
    }

    private static void digestShape(String value){if(value==null||!value.matches("[a-f0-9]{64}"))throw refusal();}
    private static String digest(Path file,long maximum){
        try(var input=Files.newInputStream(file)){
            var digest=MessageDigest.getInstance("SHA-256");var bytes=new byte[65536];long count=0;int size;
            while((size=input.read(bytes))!=-1){count=Math.addExact(count,size);if(count>maximum)throw refusal();digest.update(bytes,0,size);}
            return HexFormat.of().formatHex(digest.digest());
        }catch(Exception error){throw refusal();}
    }
    private static IllegalStateException refusal(){return new IllegalStateException("startup_source_inputs_changed");}
}
