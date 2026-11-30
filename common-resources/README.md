# Application registries

A fresh checkout can run the `empty_template` and `demo_typeser` configurations using the bundled registry. Maven copies only `typeser-demo-apps.json` from this directory to the Java classpath root. [Bundled registry](typeser-demo-apps.json)

## Add your own configuration

Create `common-resources/typeser-apps.json` when you add your first solution. For example, once your task tracker has a manifest at `solutions/tasks/typeser-apps.json`, put this in the new file. [Create a solution from a template](../docs/operations.md#add-a-configuration)

```json
{
  "include": [
    "solutions/tasks/typeser-apps.json"
  ]
}
```

Each path starts at the **checkout root** and follows `solutions/<name>/typeser-apps.json`. If your checkout already has the index at its root, move it here with the same include paths. Add one entry per solution. The launcher and dev Java load the listed manifests alongside the bundled registry. Each solution supplies its own schema and application IDs. The configurations in an environment share its database and Java host.

Run this from the checkout root to validate the registries and see which manifests were loaded.

```sh
node scripts/typeser.mjs check
```

The platform ignores this checkout's `common-resources/typeser-apps.json`. Track each application's deployment manifest in its own repository. Contributors can run the public templates with the bundled registry alone.
