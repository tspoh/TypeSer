package p.dev;

import lombok.Data;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Profile;
import org.springframework.core.env.Environment;
import org.springframework.core.env.Profiles;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import p.App;
import p.root.ApplicationRegistry;
import p.root.DeployToken;
import p.root.EntityRootEntryPoint;
import p.root.Enums;
import p.root.PgPublicationSnapshots;
import p.root.PublicationReadiness;

import javax.sql.DataSource;

import java.io.IOException;
import java.net.URI;
import java.net.URISyntaxException;
import java.nio.file.Files;
import java.nio.file.FileVisitResult;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.nio.file.SimpleFileVisitor;
import java.nio.file.StandardCopyOption;
import java.nio.file.StandardOpenOption;
import java.nio.charset.StandardCharsets;
import java.nio.file.attribute.BasicFileAttributes;
import java.util.*;
import java.sql.SQLException;

@RestController
@Profile({"dev", "local_prod", "local_qa"})  // Controlled source operations are available only in local authoring profiles.
public class ControllerDevFileReplacement {
    @Value("${auth.deploy-secret:}")
    String deploySecret;

    @Autowired
    App.AppCtx appCtx;

    @Autowired
    Environment environment;

    @Autowired
    DataSource dataSource;

    @PostMapping("/api/dev/refresh-java")
    public Map<String, Object> refreshJava(
            @RequestAttribute EntityRootEntryPoint entryPoint,
            @RequestHeader(value = "X-Deploy-Token", required = false) String tokenHeader) {
        if (deploySecret == null || deploySecret.isBlank()) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Java refresh requires a deploy secret");
        }
        requireToken(null, tokenHeader, deploySecret);
        if (entryPoint.getId() != 0) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Java refresh requires the ROOT entry point");
        }
        int entryPoints = appCtx.initializeMissingSchemasAndReload();
        return Map.of("ok", 1, "entry_points", entryPoints);
    }

    @PostMapping("/api/dev/delete-qa-schema")
    public Map<String, Object> deleteQaSchema(
            @RequestAttribute EntityRootEntryPoint entryPoint,
            @RequestParam String schema,
            @RequestHeader(value = "X-Deploy-Token", required = false) String tokenHeader) {
        if (!environment.acceptsProfiles(Profiles.of("local_qa"))) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "QA schema deletion requires local_qa");
        }
        return deleteLocalSchema(entryPoint, schema, tokenHeader);
    }

    @PostMapping("/api/dev/delete-local-schema")
    public Map<String, Object> deleteLocalSchema(
            @RequestAttribute EntityRootEntryPoint entryPoint,
            @RequestParam String schema,
            @RequestHeader(value = "X-Deploy-Token", required = false) String tokenHeader) {
        boolean qaReset = environment.acceptsProfiles(Profiles.of("local_qa"));
        if (!qaReset && !environment.acceptsProfiles(Profiles.of("dev"))) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Schema deletion requires dev or local_qa");
        }
        if (deploySecret == null || deploySecret.isBlank()) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Local schema deletion requires a deploy secret");
        }
        requireToken(null, tokenHeader, deploySecret);
        if (entryPoint.getId() != 0) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Local schema deletion requires the ROOT entry point");
        }
        if (schema == null || schema.isBlank() || "app".equals(schema)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "A non-app configuration schema is required");
        }
        var expectedDatabase = ApplicationRegistry.load(environment).select(environment).deployment().database();
        try (var connection = dataSource.getConnection()) {
            if (!connection.getAutoCommit()) {
                throw new IllegalStateException("Local schema deletion requires a fresh auto-commit connection");
            }
            connection.setAutoCommit(false);
            try {
                try (var statement = connection.createStatement();
                     var result = statement.executeQuery("SELECT current_database()")) {
                    if (!result.next() || !expectedDatabase.equals(result.getString(1))) {
                        throw new IllegalStateException("Schema deletion requires database " + expectedDatabase);
                    }
                }
                try (var statement = connection.prepareStatement(
                        "SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext(current_database()), pg_catalog.hashtext(?))")) {
                    statement.setString(1, schema);
                    statement.execute();
                }
                try (var statement = connection.prepareStatement(
                        "SELECT EXISTS (SELECT 1 FROM app.entity_schema WHERE id = ?), " +
                        "EXISTS (SELECT 1 FROM pg_catalog.pg_namespace WHERE nspname = ?)")) {
                    statement.setString(1, schema);
                    statement.setString(2, schema);
                    try (var result = statement.executeQuery()) {
                        if (!result.next() || !result.getBoolean(1) || !result.getBoolean(2)) {
                            throw new IllegalStateException("Registered configuration schema must exist before deletion: " + schema);
                        }
                    }
                }
                try (var statement = connection.createStatement()) {
                    statement.execute("DROP SCHEMA \"" + schema.replace("\"", "\"\"") + "\" CASCADE");
                }
                connection.commit();
                return Map.of("ok", 1, "schema", schema, "database", expectedDatabase);
            } catch (Throwable error) {
                try {
                    connection.rollback();
                } catch (SQLException rollbackError) {
                    error.addSuppressed(rollbackError);
                }
                throw error;
            } finally {
                connection.setAutoCommit(true);
            }
        } catch (SQLException error) {
            throw new IllegalStateException("Local configuration schema deletion failed: " + schema, error);
        }
    }

    @Data
    public static class Req {
        String filePath;
        String newFilePath;
        String replacement;
        String replacement2;
        String replacementFallback;
        String blockStart;
        String blockEnd;
        Boolean createIfAbsent;
        String saveId;
        String expectedContent;
        Boolean wholeFile;
    }

    @Data
    public static class RecreateFromMdReq {
        String sourceFilePath;
        String targetFilePath;
        String expectedContent;
        String replacementContent;
        List<String> replacements;
        String blockStart;
        String blockEnd;
    }

    @Data
    public static class ClearSiteFormsReq {
        String sourceFilePath;
        List<String> siteNames;
    }

    @PostMapping("/api/dev/create-if-absent")
    public Map<String, Object> createIfAbsent(@RequestBody List<Req> req,
                                              @RequestParam(required = false) String token,
                                              @RequestHeader(value = "X-Deploy-Token", required = false) String tokenHeader) {
        requireSecret(token, tokenHeader);
        Path projectDir = p.root.ApplicationRegistry.projectRoot();

        int created = 0;
        int ok = 1;
        List<String> msg = new ArrayList<>();

        for (Req r : req) {
            var path = resolveProjectPath(projectDir, r.filePath);
            if (path == null) {
                ok = 0;
                msg.add("Path is outside project: " + r.filePath);
                continue;
            }

            try {
                if (Files.exists(path)) {
                    msg.add("Already exists: " + path);
                    continue;
                }

                var parent = path.getParent();
                if (parent != null) {
                    createProjectDirectories(projectDir, parent);
                }

                writeProjectFile(projectDir, path, r.replacement == null ? "" : r.replacement, true);
                created++;
                msg.add("Created: " + path);

            } catch (IOException e) {
                ok = 0;
                e.printStackTrace();
                msg.add("Error creating file: " + path + " - " + e.getMessage());
            }
        }

        return Map.of(
                "ok", ok,
                "msg", msg,
                "created", created
        );
    }

    private record PlannedFile(Path source,Path target,String content,String baseline,boolean create,boolean skip) {}
    private record SavedFiles(Map<String,Object> result,List<PlannedFile> planned) {}
    private record Recreation(Path source,Path target,String baseline,String content) {}
    private record Recreated(Map<String,Object> result,List<Recreation> planned) {}
    private record Cleared(Map<String,Object> result,List<Path> deletions) {}

    @PostMapping("/api/dev/save-files")
    public synchronized Map<String, Object> saveFiles(@RequestBody List<Req> requests,
                                                      @RequestParam(required = false) String token,
                                                      @RequestHeader(value = "X-Deploy-Token", required = false) String tokenHeader) {
        return saveFilesOwned(requests,token,tokenHeader).result();
    }

    private SavedFiles saveFilesOwned(List<Req> requests, String token, String tokenHeader) {
        requireSecret(token, tokenHeader);
        List<PlannedFile> planned = new ArrayList<>();
        if (requests == null || requests.isEmpty() || requests.size() > 4096) {
            return new SavedFiles(Map.of("ok", 0, "msg", List.of("Expected 1..4096 controlled file operations")), List.copyOf(planned));
        }
        Path projectDir = p.root.ApplicationRegistry.projectRoot();
        LinkedHashSet<Path> watchedPaths = new LinkedHashSet<>();
        HashSet<Path> claimedPaths = new HashSet<>();

        try {
            for (Req request : requests) {
                if (request == null) return new SavedFiles(Map.of("ok", 0, "msg", List.of("Controlled file operation is null")), List.copyOf(planned));
                Path source = resolveProjectPath(projectDir, request.filePath);
                if (source == null) {
                    return new SavedFiles(Map.of("ok", 0, "msg", List.of("Path is outside project: " + request.filePath)), List.copyOf(planned));
                }
                boolean create = Boolean.TRUE.equals(request.createIfAbsent);
                Path target = source;
                if (!create && request.newFilePath != null) {
                    target = resolveProjectPath(projectDir, request.newFilePath);
                    if (target == null) {
                        return new SavedFiles(Map.of("ok", 0, "msg", List.of("Path is outside project: " + request.newFilePath)), List.copyOf(planned));
                    }
                }
                if (!claimedPaths.add(source) || !target.equals(source) && !claimedPaths.add(target)) {
                    return new SavedFiles(Map.of("ok", 0, "msg", List.of("Duplicate controlled file path: " + request.filePath)), List.copyOf(planned));
                }
                watchedPaths.add(source);
                watchedPaths.add(target);

                if (request.replacement == null) {
                    return new SavedFiles(Map.of("ok", 0, "msg", List.of("replacement is required for " + request.filePath)), List.copyOf(planned));
                }
                if (create) {
                    if (request.newFilePath != null || request.replacement2 != null) {
                        return new SavedFiles(Map.of("ok", 0, "msg", List.of("Create-if-absent does not support rename or a second replacement")), List.copyOf(planned));
                    }
                    planned.add(new PlannedFile(source, target, request.replacement, null, true, Files.exists(source)));
                    continue;
                }
                boolean sourceExists = Files.isRegularFile(source);
                if (!sourceExists && Files.exists(source)) {
                    return new SavedFiles(Map.of("ok", 0, "msg", List.of("Source file not found: " + request.filePath)), List.copyOf(planned));
                }
                if (!sourceExists && request.replacementFallback == null) {
                    return new SavedFiles(Map.of("ok", 0, "msg", List.of("Source file not found: " + request.filePath)), List.copyOf(planned));
                }
                if (!target.equals(source)) {
                    if (Files.exists(target)) {
                        return new SavedFiles(Map.of("ok", 0, "msg", List.of("Rename target already exists: " + request.newFilePath)), List.copyOf(planned));
                    }
                    Path targetParent = target.getParent();
                    if (targetParent == null || !Files.isDirectory(targetParent)) {
                        return new SavedFiles(Map.of("ok", 0, "msg", List.of("Rename target directory not found: " + request.newFilePath)), List.copyOf(planned));
                    }
                }
                String blockStart = request.blockStart == null ? "/*<<MD*/" : request.blockStart;
                String blockEnd = request.blockEnd == null ? "/*MD>>*/" : request.blockEnd;
                if (blockStart.isBlank() || blockEnd.isBlank() || blockStart.equals(blockEnd)) {
                    return new SavedFiles(Map.of("ok", 0, "msg", List.of("blockStart and blockEnd must be distinct non-blank strings")), List.copyOf(planned));
                }
                String content = sourceExists ? readProjectFile(projectDir, source) : request.replacementFallback;
                if (request.expectedContent != null && !request.expectedContent.equals(content)) {
                    return new SavedFiles(Map.of("ok", 0, "msg", List.of("Source changed since planning: " + request.filePath)), List.copyOf(planned));
                }
                if (Boolean.TRUE.equals(request.wholeFile)) {
                    if (!sourceExists || request.expectedContent == null || request.replacement2 != null) {
                        return new SavedFiles(Map.of("ok", 0, "msg", List.of("Whole-file save requires an existing source and expectedContent")), List.copyOf(planned));
                    }
                    planned.add(new PlannedFile(source, target, request.replacement, content, false, false));
                    continue;
                }
                List<String> replacements = new ArrayList<>();
                replacements.add(request.replacement);
                if (request.replacement2 != null) replacements.add(request.replacement2);
                int blockCount = countMDBlocks(content, blockStart, blockEnd);
                if (blockCount != replacements.size()) {
                    return new SavedFiles(Map.of("ok", 0, "msg", List.of(
                            "Found " + blockCount + " MD blocks but received " + replacements.size() +
                                    " replacements for " + request.filePath
                    )), List.copyOf(planned));
                }
                String nextContent = content;
                for (int index = replacements.size() - 1; index >= 0; index--) {
                    nextContent = replaceMDBlock(nextContent, replacements.get(index), index, blockStart, blockEnd);
                }
                planned.add(new PlannedFile(source, target, nextContent, sourceExists ? content : null, !sourceExists, false));
            }
        } catch (RuntimeException | IOException error) {
            return new SavedFiles(Map.of("ok", 0, "msg", List.of("Cannot prepare controlled save: " + exceptionMessage(error))), List.copyOf(planned));
        }

        String saveId = UUID.randomUUID().toString();
        try {
            for (PlannedFile file : planned) {
                requireUnlinkedProjectPath(projectDir, file.source);
                requireUnlinkedProjectPath(projectDir, file.target);
                if (!file.skip && file.baseline != null && !file.baseline.equals(readProjectFile(projectDir, file.source))) {
                    throw new IOException("Source changed since planning: " + file.source);
                }
            }
            writeControlledSaveMarker(projectDir, saveId, "active", System.currentTimeMillis() + 30_000, watchedPaths);
        } catch (IOException error) {
            return new SavedFiles(Map.of("ok", 0, "msg", List.of("Cannot coordinate development reload: " + exceptionMessage(error))), List.copyOf(planned));
        }

        int written = 0;
        int created = 0;
        int renamed = 0;
        try {
            for (PlannedFile file : planned) {
                if (file.skip) continue;
                if (file.create) {
                    Path parent = file.target.getParent();
                    if (parent != null) createProjectDirectories(projectDir, parent);
                    writeProjectFile(projectDir, file.target, file.content, true);
                    created++;
                } else {
                    if (!file.baseline.equals(readProjectFile(projectDir, file.source))) {
                        throw new IOException("Source changed during controlled save: " + file.source);
                    }
                    writeProjectFile(projectDir, file.source, file.content, false);
                    if (!file.target.equals(file.source)) {
                        moveProjectFile(projectDir, file.source, file.target);
                        renamed++;
                    }
                }
                written++;
            }
            return new SavedFiles(Map.of(
                    "ok", 1,
                    "save_id", saveId,
                    "written", written,
                    "created", created,
                    "renamed", renamed,
                    "msg", List.of("Controlled source save completed")
            ), List.copyOf(planned));
        } catch (IOException error) {
            return new SavedFiles(Map.of(
                    "ok", 0,
                    "written", written,
                    "msg", List.of("Controlled source save stopped after " + written + " files: " + exceptionMessage(error))
            ), List.copyOf(planned));
        }
        }

    @PostMapping("/api/dev/complete-save-files")
    public synchronized Map<String, Object> completeSaveFiles(@RequestBody Req request,
                                                              @RequestParam(required = false) String token,
                                                              @RequestHeader(value = "X-Deploy-Token", required = false) String tokenHeader) {
        requireSecret(token, tokenHeader);
        if (request == null || request.saveId == null) {
            return Map.of("ok", 0, "msg", List.of("saveId is required"));
        }
        Path projectDir = p.root.ApplicationRegistry.projectRoot();
        Path marker = controlledSaveMarker(projectDir);
        try {
            List<String> lines = readProjectFile(projectDir, marker).lines().toList();
            if (lines.size() < 4 || !"R1_CONTROLLED_SAVE_V1".equals(lines.get(0)) ||
                    !request.saveId.equals(lines.get(1)) || !"active".equals(lines.get(2))) {
                return Map.of("ok", 0, "msg", List.of("Controlled save is no longer active"));
            }
            List<Path> watchedPaths = lines.subList(4, lines.size()).stream().map(Paths::get).toList();
            writeControlledSaveMarker(projectDir, request.saveId, "done", System.currentTimeMillis() + 10_000, watchedPaths);
            return Map.of("ok", 1, "msg", List.of("Development reload released"));
        } catch (IOException | RuntimeException error) {
            return Map.of("ok", 0, "msg", List.of("Cannot release development reload: " + exceptionMessage(error)));
        }
    }

    @PostMapping("/api/dev/replace-md")
    public Map<String, Object> replaceMD(@RequestBody Req req,
                                         @RequestParam(required = false) String token,
                                         @RequestHeader(value = "X-Deploy-Token", required = false) String tokenHeader) {
        requireSecret(token, tokenHeader);
        Path projectDir = p.root.ApplicationRegistry.projectRoot();
        var filePath = resolveProjectPath(projectDir, req.filePath);
        if (filePath == null) {
            return Map.of("ok", 0, "msg", List.of("Path is outside project: " + req.filePath));
        }
        Path newFilePath = null;
        if (req.newFilePath != null) {
            newFilePath = resolveProjectPath(projectDir, req.newFilePath);
            if (newFilePath == null) {
                return Map.of("ok", 0, "msg", List.of("Path is outside project: " + req.newFilePath));
            }
            if (!newFilePath.equals(filePath)) {
                if (Files.exists(newFilePath)) {
                    return Map.of("ok", 0, "msg", List.of("Rename target already exists: " + req.newFilePath));
                }
                var newParent = newFilePath.getParent();
                if (newParent == null || !Files.isDirectory(newParent)) {
                    return Map.of("ok", 0, "msg", List.of("Rename target directory not found: " + req.newFilePath));
                }
            }
        }
        try {
            // Read the source text
            String content = readProjectFile(projectDir, filePath);
            var replacements = new ArrayList<String>();
            if (req.replacement == null) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "replacement is required");
            }
            var blockStart = req.blockStart == null ? "/*<<MD*/" : req.blockStart;
            var blockEnd = req.blockEnd == null ? "/*MD>>*/" : req.blockEnd;
            if (blockStart.isBlank() || blockEnd.isBlank() || blockStart.equals(blockEnd)) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "blockStart and blockEnd must be distinct non-blank strings");
            }
            replacements.add(req.replacement);
            if (req.replacement2 != null) replacements.add(req.replacement2);

            int blockCount = countMDBlocks(content, blockStart, blockEnd);
            if (blockCount > replacements.size()) {
                throw new ResponseStatusException(
                        HttpStatus.BAD_REQUEST,
                        "Found " + blockCount + " MD blocks but received only " + replacements.size() + " replacements"
                );
            }
            if (blockCount < replacements.size()) {
                throw new ResponseStatusException(
                        HttpStatus.BAD_REQUEST,
                        "Found " + blockCount + " MD blocks but received " + replacements.size() + " replacements"
                );
            }

            String newContent = content;
            for (int i = replacements.size() - 1; i >= 0; i--) {
                newContent = replaceMDBlock(newContent, replacements.get(i), i, blockStart, blockEnd);
            }
            System.out.println(newContent);
            // Write the updated source text
            writeProjectFile(projectDir, filePath, newContent, false);

            if (newFilePath != null && !newFilePath.equals(filePath)) {
                moveProjectFile(projectDir, filePath, newFilePath);
                return Map.of(
                        "ok", 1,
                        "msg", List.of("MD replaced.", "File renamed to " + req.newFilePath),
                        "newFilePath", req.newFilePath
                );
            }
            return Map.of("ok", 1, "msg", List.of("MD replaced."));

        } catch (IOException e) {
            e.printStackTrace();
            return Map.of("ok",0,"msg", List.of("Error r/w file - " + filePath));
        }
    }

    @PostMapping("/api/dev/recreate-from-md")
    public Map<String, Object> recreateFromMD(@RequestBody RecreateFromMdReq req,
                                               @RequestParam(required = false) String token,
                                               @RequestHeader(value = "X-Deploy-Token", required = false) String tokenHeader) {
        return recreateOwned(req,token,tokenHeader,true).result();
    }

    private Recreated recreateOwned(RecreateFromMdReq req, String token, String tokenHeader, boolean apply) {
        requireSecret(token, tokenHeader);
        List<Recreation> planned = new ArrayList<>();
        Path projectDir = p.root.ApplicationRegistry.projectRoot();
        Path sourceDir = templateSourceRoot(projectDir, req.sourceFilePath);
        Path sourceFilePath = resolveProjectPath(sourceDir, req.sourceFilePath);
        Path targetFilePath = resolveProjectPath(projectDir, req.targetFilePath);
        if (sourceFilePath == null) {
            return new Recreated(Map.of("ok", 0, "msg", List.of("Source path is outside project: " + req.sourceFilePath)), List.copyOf(planned));
        }
        if (targetFilePath == null) {
            return new Recreated(Map.of("ok", 0, "msg", List.of("Target path is outside project: " + req.targetFilePath)), List.copyOf(planned));
        }
        if (sourceFilePath.equals(targetFilePath)) {
            return new Recreated(Map.of("ok", 0, "msg", List.of("Source and target paths must be different")), List.copyOf(planned));
        }
        if (!Files.isRegularFile(sourceFilePath)) {
            return new Recreated(Map.of("ok", 0, "msg", List.of("Source file not found: " + req.sourceFilePath)), List.copyOf(planned));
        }
        if (req.replacements == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "replacements is required");
        }

        String blockStart = req.blockStart == null ? "/*<<MD*/" : req.blockStart;
        String blockEnd = req.blockEnd == null ? "/*MD>>*/" : req.blockEnd;
        if (blockStart.isBlank() || blockEnd.isBlank() || blockStart.equals(blockEnd)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "blockStart and blockEnd must be distinct non-blank strings");
        }

        try {
            String sourceContent = readProjectFile(sourceDir, sourceFilePath);
            if (req.replacementContent != null && (req.expectedContent == null || !req.expectedContent.equals(sourceContent))) {
                return new Recreated(Map.of("ok", 0, "msg", List.of("Source changed since projection planning")), List.copyOf(planned));
            }
            String targetContent = req.replacementContent;
            if (targetContent == null) {
                int blockCount = countMDBlocks(sourceContent, blockStart, blockEnd);
                if (blockCount != req.replacements.size()) {
                    throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                            "Found " + blockCount + " MD blocks but received " + req.replacements.size() + " replacements");
                }
                targetContent = sourceContent;
                for (int i = req.replacements.size() - 1; i >= 0; i--) {
                    String replacement = req.replacements.get(i);
                    if (replacement == null) {
                        throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Replacement " + i + " is null");
                    }
                    targetContent = replaceMDBlock(targetContent, replacement, i, blockStart, blockEnd);
                }
            }
            Path targetDirectory = targetFilePath.getParent();
            if (targetDirectory == null || !targetDirectory.startsWith(projectDir)) {
                return new Recreated(Map.of("ok", 0, "msg", List.of("Invalid target directory: " + req.targetFilePath)), List.copyOf(planned));
            }
            if(apply)createProjectDirectories(projectDir, targetDirectory);
            if (!sourceContent.equals(readProjectFile(sourceDir, sourceFilePath))) {
                return new Recreated(Map.of("ok", 0, "msg", List.of("Source changed during projection")), List.copyOf(planned));
            }
            if (apply) writeProjection(projectDir, targetFilePath, targetContent);
            planned.add(new Recreation(sourceFilePath,targetFilePath,sourceContent,targetContent));
            return new Recreated(Map.of(
                    "ok", 1,
                    "msg", List.of("Target recreated from source MD template."),
                    "targetFilePath", req.targetFilePath,
                    "blocks", req.replacements.size()
            ), List.copyOf(planned));
        } catch (IOException e) {
            return new Recreated(Map.of("ok", 0, "msg", List.of("Error recreating target file: " + exceptionMessage(e))), List.copyOf(planned));
        }
        }

    @PostMapping("/api/dev/clear-site-forms")
    public Map<String, Object> clearSiteForms(@RequestBody ClearSiteFormsReq req,
                                             @RequestParam(required = false) String token,
                                             @RequestHeader(value = "X-Deploy-Token", required = false) String tokenHeader) {
        return clearOwned(req,token,tokenHeader,true).result();
    }

    private Cleared clearOwned(ClearSiteFormsReq req, String token, String tokenHeader, boolean apply) {
        requireSecret(token, tokenHeader);
        List<Path> deletionPaths = new ArrayList<>();
        try {
            Path projectDir = p.root.ApplicationRegistry.projectRoot();
            Path sourcePath = resolveProjectPath(projectDir, req.sourceFilePath);
            if (sourcePath == null || !(sourcePath.startsWith(projectDir.resolve("src")) ||
                    ApplicationRegistry.source(projectDir,environment).registry().schemas().values().stream().anyMatch(schema ->
                            (schema.sourcePath().matches("solutions(?:\\.demo)?/[a-z0-9][a-z0-9_-]*") || ApplicationRegistry.usesInstalledPlatform()) &&
                            projectDir.resolve(schema.sourcePath()).normalize().resolve("md.tsx").equals(sourcePath))) ||
                    !sourcePath.getFileName().toString().equals("md.tsx")) {
                return new Cleared(Map.of("ok", 0, "msg", List.of("Expected a registered configuration source md.tsx")), List.copyOf(deletionPaths));
            }
            requireUnlinkedProjectPath(projectDir, sourcePath);
            if (!Files.isRegularFile(sourcePath, LinkOption.NOFOLLOW_LINKS)) {
                return new Cleared(Map.of("ok", 0, "msg", List.of("Source md.tsx not found")), List.copyOf(deletionPaths));
            }
            if (req.siteNames == null) {
                return new Cleared(Map.of("ok", 0, "msg", List.of("siteNames is required")), List.copyOf(deletionPaths));
            }

            // Inspect every target before deleting anything. The forms roots themselves remain.
            for (String siteName : new LinkedHashSet<>(req.siteNames)) {
                if (siteName == null || !siteName.matches("[a-z][a-z0-9_]*\\$") || siteName.equals("admin$")) {
                    return new Cleared(Map.of("ok", 0, "msg", List.of("Invalid non-admin site name")), List.copyOf(deletionPaths));
                }
                Path formsDir = sourcePath.getParent().resolve("sites").resolve(siteName).resolve("forms").normalize();
                requireUnlinkedProjectPath(projectDir, formsDir);
                Path styleSheet = formsDir.resolveSibling("md-styles.module.css");
                requireUnlinkedProjectPath(projectDir, styleSheet);
                if (Files.exists(styleSheet, LinkOption.NOFOLLOW_LINKS)) {
                    if (!Files.isRegularFile(styleSheet, LinkOption.NOFOLLOW_LINKS)) throw new IOException("Invalid site style sheet: " + styleSheet);
                    deletionPaths.add(styleSheet);
                }
                if (Files.notExists(formsDir, LinkOption.NOFOLLOW_LINKS)) continue;
                if (!Files.isDirectory(formsDir, LinkOption.NOFOLLOW_LINKS)) {
                    return new Cleared(Map.of("ok", 0, "msg", List.of("Site forms path is not a directory: " + formsDir)), List.copyOf(deletionPaths));
                }
                Files.walkFileTree(formsDir, new SimpleFileVisitor<>() {
                    @Override
                    public FileVisitResult preVisitDirectory(Path dir, BasicFileAttributes attrs) throws IOException {
                        if(!apply)rejectPrivatePath(projectDir,dir);
                        requireUnlinkedProjectPath(projectDir, dir);
                        return FileVisitResult.CONTINUE;
                    }

                    @Override
                    public FileVisitResult visitFile(Path file, BasicFileAttributes attrs) throws IOException {
                        if(!apply)rejectPrivatePath(projectDir,file);
                        requireUnlinkedProjectPath(projectDir, file);
                        if (!attrs.isRegularFile()) throw new IOException("Unsupported site forms entry: " + file);
                        deletionPaths.add(file);
                        return FileVisitResult.CONTINUE;
                    }

                    @Override
                    public FileVisitResult postVisitDirectory(Path dir, IOException error) throws IOException {
                        if (error != null) throw error;
                        if (!dir.equals(formsDir)) deletionPaths.add(dir);
                        return FileVisitResult.CONTINUE;
                    }
                });
            }
            int removedFiles = 0;
            for (Path path : deletionPaths) {
                requireUnlinkedProjectPath(projectDir, path);
                if (Files.isRegularFile(path, LinkOption.NOFOLLOW_LINKS)) removedFiles++;
                if(apply)Files.delete(path);
            }
            return new Cleared(Map.of("ok", 1, "removed_files", removedFiles,
                    "msg", List.of("Site forms directories cleared. Generated forms will be recreated from canonical sources.")), List.copyOf(deletionPaths));
        } catch (IOException e) {
            return new Cleared(Map.of("ok", 0, "msg", List.of("Cannot clear site forms: " + exceptionMessage(e))), List.copyOf(deletionPaths));
        }
        }

    public record FirstTsRequest(String runId,List<Req> files) {}
    public record FirstSite(int siteId,String name) {}
    public record FirstSitesRequest(String runId,String sourceFilePath,List<FirstSite> sites,List<RecreateFromMdReq> files) {}
    record FirstSourceRun(String runId,EntityRootEntryPoint point,PublicationReadiness.Facts facts,
                          PgPublicationSnapshots snapshots,FirstPublicationEvidence evidence,LauncherLifecycle lifecycle) {}

    synchronized Map<String,Object> firstTs(FirstTsRequest request,FirstSourceRun run,String token)throws Exception {
        Path own=firstRoot(run);requireNoActiveSave();
        if(request==null||!run.runId().equals(request.runId())||request.files()==null||request.files().isEmpty()||request.files().size()>4096)throw new IllegalArgumentException("Invalid first TS plan");
        for(var file:request.files()){
            if(file==null)throw new IllegalArgumentException("Null first TS file");
            firstWritePath(own,file.filePath);
            if(file.newFilePath!=null)firstWritePath(own,file.newFilePath);
        }
        var before=run.snapshots().configurationSources(run.point());
        var attempt=run.evidence().beginTs(run.point(),run.runId(),run.facts(),run.snapshots(),before);
        try{
            var saved=saveFilesOwned(request.files(),null,token);
            if(!Integer.valueOf(1).equals(saved.result().get("ok"))){run.evidence().attention(attempt,"ts_write_failed");return saved.result();}
            var expected=new java.util.TreeMap<>(before);
            for(var file:saved.planned()){
                if(file.skip())continue;
                if(!file.content().equals(readProjectFile(ApplicationRegistry.projectRoot(),file.target())))throw new IOException("TS target changed after write");
                expected.put(sourceRelative(file.target()),sourceHash(file.content()));
                if(!file.source().equals(file.target())){
                    if(Files.exists(file.source(),LinkOption.NOFOLLOW_LINKS))throw new IOException("TS rename source is still present");
                    expected.remove(sourceRelative(file.source()));
                }
            }
            finishFirstSources(run,attempt,expected,(String)saved.result().get("save_id"),token);
            return saved.result();
        }catch(Exception|Error failure){run.evidence().attention(attempt,"ts_completion_unconfirmed");throw failure;}
    }

    synchronized Map<String,Object> firstSites(FirstSitesRequest request,FirstSourceRun run,String token)throws Exception {
        Path own=firstRoot(run);requireNoActiveSave();
        if(request==null||!run.runId().equals(request.runId())||request.sites()==null||request.sites().isEmpty()
                ||request.files()==null||request.files().isEmpty()||request.files().size()>4096)throw new IllegalArgumentException("Invalid first Sites plan");
        if(!own.resolve("md.tsx").equals(firstReadPath(own,request.sourceFilePath())))throw new IllegalArgumentException("Canonical MD source required");
        var registry=ApplicationRegistry.source(ApplicationRegistry.projectRoot(),environment).registry();
        var required=registry.applications().values().stream().filter(app->app.schema().equals(run.point().getSchema().getId())
                &&java.util.Set.of("corp","www").contains(app.requestMode())&&app.targets().get("dev").profiles().contains("dev"))
            .map(ApplicationRegistry.Application::siteId).collect(java.util.stream.Collectors.toSet());
        var declared=new java.util.HashSet<Integer>();var names=new java.util.HashSet<String>();var siteRoots=new java.util.LinkedHashMap<String,Path>();
        for(var site:request.sites()){
            if(site==null||site.name()==null||!site.name().matches("[A-Za-z_$][A-Za-z0-9_$]*")||site.name().equals("admin$")
                    ||!declared.add(site.siteId())||!names.add(site.name().toLowerCase(java.util.Locale.ROOT)))throw new IllegalArgumentException("Invalid first site identity");
            siteRoots.put(site.name(),own.resolve("sites").resolve(site.name()));
        }
        if(!declared.equals(required))throw new IllegalArgumentException("First Sites must include every registered application site");
        var targets=new java.util.HashSet<Path>();var plans=new ArrayList<Recreation>();
        for(var file:request.files()){
            if(file==null)throw new IllegalArgumentException("Null first site file");
            var source=firstReadPath(own,file.sourceFilePath);var target=firstWritePath(own,file.targetFilePath);
            if(Files.exists(target,LinkOption.NOFOLLOW_LINKS)&&!Files.isRegularFile(target,LinkOption.NOFOLLOW_LINKS))throw new IOException("First site target is not a regular file");
            if(source.startsWith(own.resolve("sites")))throw new IllegalArgumentException("Site templates must be canonical");
            if(siteRoots.values().stream().noneMatch(site->target.equals(site.resolve("md.tsx"))||target.equals(site.resolve("md-forms.tsx"))||target.startsWith(site.resolve("forms")))
                    ||!targets.add(target))throw new IllegalArgumentException("Invalid or duplicate first site target");
            var prepared=recreateOwned(file,null,token,false);
            if(!Integer.valueOf(1).equals(prepared.result().get("ok")))return prepared.result();
            plans.addAll(prepared.planned());
        }
        for(var left:targets)for(var right:targets)if(!left.equals(right)&&right.startsWith(left))throw new IllegalArgumentException("First site targets overlap");
        for(var plan:plans)java.nio.charset.StandardCharsets.UTF_8.newEncoder().encode(java.nio.CharBuffer.wrap(plan.content()));
        for(var site:siteRoots.values())if(!targets.contains(site.resolve("md.tsx"))||!targets.contains(site.resolve("md-forms.tsx")))throw new IllegalArgumentException("Incomplete first site core files");
        var clear=new ClearSiteFormsReq();clear.sourceFilePath=request.sourceFilePath();clear.siteNames=new ArrayList<>(siteRoots.keySet());
        var removal=clearOwned(clear,null,token,false);
        if(!Integer.valueOf(1).equals(removal.result().get("ok")))return removal.result();
        var before=run.snapshots().configurationSources(run.point());
        var attempt=run.evidence().beginSites(run.point(),run.runId(),run.facts(),before);
        var saveId=UUID.randomUUID().toString();
        try{
            var watched=new LinkedHashSet<Path>();watched.addAll(targets);watched.addAll(removal.deletions());for(var plan:plans)watched.add(plan.source());
            writeControlledSaveMarker(ApplicationRegistry.projectRoot(),saveId,"active",System.currentTimeMillis()+30_000,watched);
            for(var deletion:removal.deletions()){rejectPrivatePath(ApplicationRegistry.projectRoot(),deletion);requireUnlinkedProjectPath(ApplicationRegistry.projectRoot(),deletion);Files.delete(deletion);}
            for(var plan:plans){
                if(!plan.baseline().equals(readProjectFile(ApplicationRegistry.projectRoot(),plan.source())))throw new IOException("Site template changed during first preparation");
                createProjectDirectories(ApplicationRegistry.projectRoot(), plan.target().getParent());
                writeProjection(ApplicationRegistry.projectRoot(), plan.target(), plan.content());
            }
            var expected=new java.util.TreeMap<>(before);
            for(var deletion:removal.deletions()){
                expected.remove(sourceRelative(deletion));
                if(targets.stream().noneMatch(target->target.equals(deletion)||target.startsWith(deletion))&&Files.exists(deletion,LinkOption.NOFOLLOW_LINKS))throw new IOException("Site deletion is unconfirmed");
            }
            for(var plan:plans){
                if(!plan.content().equals(readProjectFile(ApplicationRegistry.projectRoot(),plan.target())))throw new IOException("Site target changed after write");
                expected.put(sourceRelative(plan.target()),sourceHash(plan.content()));
            }
            finishFirstSources(run,attempt,expected,saveId,token);
            return Map.of("ok",1,"saved_sites",siteRoots.size(),"files",targets.stream().map(this::sourceRelative).sorted().toList(),"removed_files",removal.result().get("removed_files"));
        }catch(Exception|Error failure){run.evidence().attention(attempt,"sites_completion_unconfirmed");throw failure;}
    }

    private Path firstRoot(FirstSourceRun run)throws Exception {
        if(run==null||!run.lifecycle().accepting()||!run.runId().equals(run.lifecycle().runId())||run.point().getRequestMode()!=Enums.RequestMode.dba
                ||!environment.getProperty("typeser.launcher.managed",Boolean.class,false))throw new IllegalStateException("managed_run_mismatch");
        var project=ApplicationRegistry.projectRoot();var registry=ApplicationRegistry.source(project,environment).registry();var selection=registry.select(environment);
        if(!selection.profile().equals("dev")||!selection.authoring())throw new IllegalStateException("first_preparation_selected_dev_required");
        registry.deploymentIdentity(selection,run.point());
        if(appCtx.root().entryPoints().stream().noneMatch(point->point.getId().equals(run.point().getId())&&point.getSchema()!=null&&point.getSchema().getId().equals(run.point().getSchema().getId())&&point.getRequestMode()==Enums.RequestMode.dba))throw new IllegalStateException("first_preparation_entry_not_selected");
        var own=project.resolve(registry.schemas().get(run.point().getSchema().getId()).sourcePath());rejectPrivatePath(project,own);requireUnlinkedProjectPath(project,own);return own;
    }
    private Path firstWritePath(Path own,String relative)throws IOException {
        var path=firstReadPath(own,relative);
        if(!path.startsWith(own)||!path.getFileName().toString().matches(".*\\.(ts|tsx|sql)"))throw new IOException("First preparation write is outside its configuration");return path;
    }
    private Path firstReadPath(Path own,String relative)throws IOException {
        if(relative==null)throw new IOException("First preparation path is required");
        var project=ApplicationRegistry.projectRoot();var target=project.resolve(relative).normalize();rejectPrivatePath(project,target);
        if(!target.startsWith(own)&&!target.startsWith(project.resolve("src/platform")))throw new IOException("First preparation template is outside its owning roots");
        requireUnlinkedProjectPath(project,target);return target;
    }
    private void rejectPrivatePath(Path project,Path target)throws IOException {
        if(!target.isAbsolute()||!target.normalize().equals(target)||!target.startsWith(project))throw new IOException("Authoring path escapes the project");
        for(var part:project.relativize(target)){
            var name=part.toString().toLowerCase(java.util.Locale.ROOT);
            if(java.util.Set.of("secrets",".local",".planning",".git","node_modules","target","dist").contains(name))throw new IOException("Private authoring path is unavailable");
        }
    }
    private void requireNoActiveSave()throws IOException {
        var project=ApplicationRegistry.projectRoot();var marker=controlledSaveMarker(project);
        if(!Files.exists(marker,LinkOption.NOFOLLOW_LINKS))return;
        var lines=readProjectFile(project,marker).lines().toList();
        if(lines.size()<4||!"R1_CONTROLLED_SAVE_V1".equals(lines.getFirst())||!"done".equals(lines.get(2)))throw new IOException("Another controlled save is unresolved");
    }
    private void finishFirstSources(FirstSourceRun run,FirstPublicationEvidence.Attempt attempt,Map<String,String> expected,String saveId,String token)throws Exception {
        var actual=run.snapshots().configurationSources(run.point());
        if(!expected.equals(actual))throw new IOException("First preparation sources changed outside its plan");
        var project=ApplicationRegistry.projectRoot();var lines=readProjectFile(project,controlledSaveMarker(project)).lines().toList();
        if(lines.size()<4||!"R1_CONTROLLED_SAVE_V1".equals(lines.getFirst())||!saveId.equals(lines.get(1))||!"active".equals(lines.get(2)))throw new IOException("First preparation marker ownership changed");
        run.evidence().sourcesDone(attempt,actual,saveId);
        var release=new Req();release.saveId=saveId;
        if(!Integer.valueOf(1).equals(completeSaveFiles(release,null,token).get("ok")))throw new IOException("First preparation reload release is unconfirmed");
    }
    private String sourceRelative(Path target){return ApplicationRegistry.projectRoot().relativize(target).toString().replace('\\','/');}
    private String sourceHash(String content)throws Exception {return java.util.HexFormat.of().formatHex(java.security.MessageDigest.getInstance("SHA-256").digest(content.getBytes(java.nio.charset.StandardCharsets.UTF_8)));}

    private void requireUnlinkedProjectPath(Path projectDir, Path path) throws IOException {
        if (ApplicationRegistry.usesInstalledPlatform() && path.startsWith(projectDir.resolve("node_modules"))) {
            throw new IOException("Installed dependencies are outside application authoring");
        }
        if (!path.isAbsolute() || !path.normalize().equals(path) || !path.startsWith(projectDir) || path.equals(projectDir)) {
            throw new IOException("Path is outside the permitted project subtree: " + path);
        }
        if (!projectDir.toRealPath().equals(projectDir)) throw new IOException("Project root must be a physical directory");
        Path current = projectDir;
        for (Path part : projectDir.relativize(path)) {
            current = current.resolve(part);
            if (Files.notExists(current, LinkOption.NOFOLLOW_LINKS)) continue;
            if (Files.isSymbolicLink(current) || !current.toRealPath().equals(current)) {
                throw new IOException("Links and junctions are not allowed in project paths: " + current);
            }
        }
    }

    private int countMDBlocks(String content, String start, String end) {
        int count = 0;
        int searchFrom = 0;
        while (true) {
            int startIndex = content.indexOf(start, searchFrom);
            int endIndex = content.indexOf(end, searchFrom);
            if (startIndex == -1 && endIndex == -1) return count;
            if (startIndex == -1 || endIndex == -1 || endIndex < startIndex) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Malformed MD block markers");
            }
            count++;
            searchFrom = endIndex + end.length();
        }
    }

    private String replaceMDBlock(String content, String replacement, int index, String start, String end) {
        int searchFrom = 0;
        int startIndex = -1;
        int endIndex = -1;
        for (int i = 0; i <= index; i++) {
            startIndex = content.indexOf(start, searchFrom);
            if (startIndex == -1) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "MD block " + index + " not found");
            }
            endIndex = content.indexOf(end, startIndex + start.length());
            if (endIndex == -1) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Malformed MD block " + index);
            }
            searchFrom = endIndex + end.length();
        }
        int endBlockIndex = endIndex + end.length();
        return content.substring(0, startIndex)
                + start + "\n" + replacement + "\n" + end
                + content.substring(endBlockIndex);
    }

    @PostMapping("/api/dev/get-md")
    public Map<String, Object> getMD(@RequestBody Req req,
                                     @RequestParam(required = false) String token,
                                     @RequestHeader(value = "X-Deploy-Token", required = false) String tokenHeader) {
        requireSecret(token, tokenHeader);
        Path projectDir = templateSourceRoot(ApplicationRegistry.projectRoot(), req.filePath);
        var filePath = resolveProjectPath(projectDir, req.filePath);
        if (filePath == null) {
            return Map.of("ok", 0, "msg", List.of("Path is outside project: " + req.filePath));
        }
        try {
            if (!Files.isRegularFile(filePath)) {
                return Map.of("ok", 0, "msg", List.of("File not found: " + req.filePath));
            }
            return Map.of("ok", 1, "source_protocol", 2, "content", readProjectFile(projectDir, filePath));
        } catch (IOException e) {
            e.printStackTrace();
            return Map.of("ok", 0, "msg", List.of("Error reading file - " + filePath));
        }
    }

    @PostMapping("/api/dev/open-file")
    public Map<String, Object> openFile(@RequestParam String project,
                                        @RequestParam String path,
                                        @RequestParam(required = false) String token,
                                        @RequestHeader(value = "X-Deploy-Token", required = false) String tokenHeader) {
        requireSecret(token, tokenHeader);
        return openFile(project, path);
    }

    @GetMapping(value = "/api/dev/open-file", produces = MediaType.TEXT_HTML_VALUE)
    public String openFileGet(@RequestParam String project,
                              @RequestParam String path,
                              @RequestParam(required = false) String token) {
        requireToken(token, token, "codex");
        openFile(project, path);
        return """
                <!doctype html>
                <html lang="en">
                <head><meta charset="utf-8"><title>Source opened</title></head>
                <body>
                <script>window.close();</script>
                Source opened. You can close this tab.
                </body>
                </html>
                """;
    }

    private Map<String, Object> openFile(String project, String path) {
        if (!project.matches("[A-Za-z0-9._-]+")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid IDEA project name");
        }

        int lineSeparator = path.lastIndexOf(':');
        if (lineSeparator < 1 || lineSeparator == path.length() - 1) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Path must end with :line");
        }
        String line = path.substring(lineSeparator + 1);
        if (!line.chars().allMatch(Character::isDigit)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid source line");
        }
        int sourceLine = Integer.parseInt(line);
        if (sourceLine < 1) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Source line must be positive");
        }

        Path projectDir = p.root.ApplicationRegistry.projectRoot();
        Path sourceFile = resolveProjectPath(projectDir, path.substring(0, lineSeparator));
        if (sourceFile == null || !Files.isRegularFile(sourceFile)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Source file not found");
        }

        String ideaPath = projectDir.relativize(sourceFile).toString().replace('\\', '/') + ":" + (sourceLine - 1);
        try {
            String ideaUri = new URI(
                    "jetbrains",
                    "idea",
                    "/navigate/reference",
                    "project=" + project + "&path=" + ideaPath,
                    null
            ).toASCIIString();
            requireUnlinkedProjectPath(projectDir, sourceFile);
            openSystemUri(ideaUri);
            return Map.of("ok", 1, "uri", ideaUri);
        } catch (IOException | URISyntaxException e) {
            throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "Cannot open IntelliJ IDEA", e);
        }
    }

    private void openSystemUri(String uri) throws IOException {
        String os = System.getProperty("os.name").toLowerCase(Locale.ROOT);
        ProcessBuilder process = os.contains("win")
                ? new ProcessBuilder("rundll32", "url.dll,FileProtocolHandler", uri)
                : os.contains("mac")
                    ? new ProcessBuilder("open", uri)
                    : new ProcessBuilder("xdg-open", uri);
        process.start();
    }

    // Only read operations may resolve a platform template in the installed package.
    private Path templateSourceRoot(Path project, String file) {
        if (!ApplicationRegistry.usesInstalledPlatform() || file == null || !file.startsWith("src/platform/")) return project;
        if (file.contains("\\") || !Path.of(file).normalize().startsWith(Path.of("src/platform")) || !Path.of(file).normalize().equals(Path.of(file)))
            throw new IllegalArgumentException("Invalid platform template path");
        try { return ApplicationRegistry.platformRoot(project); }
        catch (IOException error) { throw new IllegalStateException("Cannot locate platform templates", error); }
    }

    private Path resolveProjectPath(Path projectDir, String filePath) {
        if (filePath == null || filePath.isBlank()) return null;
        try {
            Path requested = Paths.get(filePath);
            if (requested.isAbsolute()) return null;
            Path resolved = projectDir.resolve(requested).normalize();
            requireUnlinkedProjectPath(projectDir, resolved);
            return resolved;
        } catch (IOException | java.nio.file.InvalidPathException error) {
            return null;
        }
    }

    // Recheck at the operation boundary, including paths absent during planning.
    // Windows has no SecureDirectoryStream: a hostile host process can still swap
    // an ancestor between check and open. Authoring requires a trusted local filesystem.
    private String readProjectFile(Path projectDir, Path path) throws IOException {
        requireUnlinkedProjectPath(projectDir, path);
        try (var input = Files.newInputStream(path, LinkOption.NOFOLLOW_LINKS)) {
            return new String(input.readAllBytes(), StandardCharsets.UTF_8);
        }
    }

    private void createProjectDirectories(Path projectDir, Path path) throws IOException {
        if (path.equals(projectDir)) return;
        requireUnlinkedProjectPath(projectDir, path);
        Files.createDirectories(path);
        requireUnlinkedProjectPath(projectDir, path);
    }

    private void writeProjectFile(Path projectDir, Path path, String content, boolean create) throws IOException {
        requireUnlinkedProjectPath(projectDir, path);
        Files.writeString(path, content, StandardCharsets.UTF_8, LinkOption.NOFOLLOW_LINKS,
                create ? StandardOpenOption.CREATE_NEW : StandardOpenOption.CREATE,
                StandardOpenOption.TRUNCATE_EXISTING, StandardOpenOption.WRITE);
    }

    // Vite may open a projection as soon as its name appears in the watched site directory.
    private void writeProjection(Path projectDir, Path path, String content) throws IOException {
        requireUnlinkedProjectPath(projectDir, path);
        Path temporary = Files.createFile(path.resolveSibling(".typeser-site-" + UUID.randomUUID() + ".tmp"));
        try {
            writeProjectFile(projectDir, temporary, content, false);
            requireUnlinkedProjectPath(projectDir, temporary);
            requireUnlinkedProjectPath(projectDir, path);
            Files.move(temporary, path, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
        } finally {
            Files.deleteIfExists(temporary);
        }
    }

    private void moveProjectFile(Path projectDir, Path source, Path target) throws IOException {
        requireUnlinkedProjectPath(projectDir, source);
        requireUnlinkedProjectPath(projectDir, target);
        Files.move(source, target);
    }

    private Path controlledSaveMarker(Path projectDir) {
        return projectDir.resolve(".local/vite-cache").resolve("save-to-ts.marker");
    }

    private void writeControlledSaveMarker(Path projectDir, String saveId, String state, long expiresAt,
                                           Collection<Path> watchedPaths) throws IOException {
        Path marker = controlledSaveMarker(projectDir);
        createProjectDirectories(projectDir, marker.getParent());
        List<String> lines = new ArrayList<>();
        lines.add("R1_CONTROLLED_SAVE_V1");
        lines.add(saveId);
        lines.add(state);
        lines.add(Long.toString(expiresAt));
        for (Path watchedPath : watchedPaths) {
            requireUnlinkedProjectPath(projectDir, watchedPath);
            String normalized = watchedPath.toAbsolutePath().normalize().toString();
            lines.add(System.getProperty("os.name").toLowerCase(Locale.ROOT).contains("win")
                    ? normalized.toLowerCase(Locale.ROOT)
                    : normalized);
        }
        writeProjectFile(projectDir, marker, String.join(System.lineSeparator(), lines) + System.lineSeparator(), false);
    }

    private void requireSecret(String token, String tokenHeader) {
        requireToken(token, tokenHeader, deploySecret);
    }

    private void requireToken(String token, String tokenHeader, String expectedToken) {
        DeployToken.require(token, tokenHeader, expectedToken);
    }

    private String exceptionMessage(Throwable error) {
        Throwable cause = error;
        while (cause.getCause() != null) cause = cause.getCause();
        String message = cause.getMessage();
        return message == null || message.isBlank() ? cause.getClass().getSimpleName() : message;
    }
}
