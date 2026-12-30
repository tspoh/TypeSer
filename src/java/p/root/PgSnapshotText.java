package p.root;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;

/** Publication inputs, not a database dump. SQL and ordered arrays retain their original contents/order. */
final class PgSnapshotText {
    private PgSnapshotText() {}

    static String platform(List<PgRuntimeInstaller.SqlScript> scripts) {
        var result = new StringBuilder("R1 PG platform snapshot\n");
        for (var script : scripts) appendBlock(result, "src/sql/runtime/" + script.name(), script.sql());
        return result.toString();
    }

    static String configuration(Object payload) throws IOException {
        var mapper = new ObjectMapper();
        var blocks = new TreeMap<String, String>();
        var metadata = canonical(mapper.valueToTree(payload), "", blocks);
        var result = new StringBuilder("R1 PG configuration snapshot\n\n=== Metadata JSON ===\n");
        result.append(mapper.writerWithDefaultPrettyPrinter().writeValueAsString(metadata)).append('\n');
        blocks.forEach((path, sql) -> appendBlock(result, path, sql));
        return result.toString();
    }

    private static JsonNode canonical(JsonNode value, String path, Map<String, String> blocks) {
        if (value.isObject()) {
            var result = JsonNodeFactory.instance.objectNode();
            var names = new ArrayList<String>();
            value.fieldNames().forEachRemaining(names::add);
            names.sort(String::compareTo);
            for (var name : names) {
                var childPath = path + "/" + name.replace("~", "~0").replace("/", "~1");
                var child = value.get(name);
                if ((name.equals("sql") || name.equals("trigger_dispatch_sql")) && child.isTextual()) {
                    blocks.put(childPath, child.textValue());
                    result.set(name, JsonNodeFactory.instance.objectNode().put("snapshot_sql", childPath));
                } else result.set(name, canonical(child, childPath, blocks));
            }
            return result;
        }
        if (value.isArray()) {
            var result = JsonNodeFactory.instance.arrayNode();
            for (var i = 0; i < value.size(); i++) result.add(canonical(value.get(i), path + "/" + i, blocks));
            return result;
        }
        return value;
    }

    private static void appendBlock(StringBuilder result, String name, String text) {
        result.append("\n=== ").append(name).append(" (UTF-8 bytes: ")
                .append(text.getBytes(StandardCharsets.UTF_8).length).append(") ===\n").append(text).append('\n');
    }

    static String hash(String text) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(text.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException error) { throw new IllegalStateException(error); }
    }

    // Keep this bounded ownership list in sync when adding/changing a publication generator dependency.
    // SQL init is deliberately excluded: changing platform SQL makes old snapshots different, not invalid.
    static List<String> generatorSources() {
        return List.of(
                "src/java/p/root/PgSnapshotText.java", "src/java/p/root/PgRuntimeInstaller.java",
                "src/platform/configurator/save-to-pg.ts", "src/platform/configurator/register-query-compiler.ts",
                "src/platform/configurator/accounting-query-compiler.ts",
                "src/platform/query/register-query-compiler.ts",
                "src/platform/query/accounting-query-compiler.ts",
                "src/platform/query/report-metadata.ts",
                "src/platform/skd/types.ts",
                "src/platform/skd/expression.ts",
                "src/platform/skd/query-analyzer.ts",
                "src/platform/skd/plan-compiler.ts",
                "src/platform/skd/schema-compiler.ts",
                "src/platform/skd/settings-composer.ts",
                "src/platform/skd/standard-period.ts",
                "src/platform/skd/balance-engine.ts",
                "src/platform/configurator/document-numbering.ts", "src/platform/configurator/posting-registers.ts",
                "src/platform/metadata/document-records.ts", "src/platform/runtime/persistent-standard-commands.ts",
                "src/platform/metadata/reference-family.ts", "src/platform/metadata/exchange-plan.ts",
                "src/platform/core/constants.ts", "src/platform/core/key-names.ts", "src/platform/metadata/metadata-init.ts",
                "src/platform/core/guid.ts", "src/platform/configurator/field-indexing.ts",
                "src/platform/configurator/publication-source-result.ts", "src/platform/metadata/configuration-commands.ts",
                "src/platform/configurator/save-validation.ts", "src/platform/configurator/class-source.ts",
                "src/platform/configurator/trigger-source.ts", "src/platform/configurator/api-source.ts",
                "src/platform/configurator/api-settings.ts",
                "src/platform/configurator/site-policy.ts",
                "src/platform/core/utils.ts", "src/platform/core/format.ts",
                "src/platform/query/dynamic-view.ts", "src/platform/query/dynamic-view-settings-context.ts",
                "src/platform/metadata/metadata.ts", "src/platform/metadata/hierarchy.ts", "src/platform/metadata/api-contract.ts",
                "src/platform/metadata/api-service.ts", "src/platform/metadata/independent-info-register.ts",
                "src/platform/metadata/recorder-type.ts", "src/platform/metadata/accounting-values.ts",
                "src/platform/metadata/recorder-register.ts", "src/platform/metadata/accounting-register.ts",
                "src/platform/runtime/reference-presentation-policy.ts",
                "src/platform/metadata/impl-attr.ts", "src/platform/metadata/impl-metadata.ts",
                "src/platform/query/query-metadata.tsx", "src/java/p/root/CServicePgDba.java");
    }

    static String generatorHash(Path root) throws IOException {
        var text = new StringBuilder();
        var platform = ApplicationRegistry.platformRoot(root);
        for (var source : generatorSources()) appendBlock(text, source, Files.readString(platform.resolve(source)));
        return hash(text.toString());
    }
}
