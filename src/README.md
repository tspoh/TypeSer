# Source layout

| Directory | What to look for |
| --- | --- |
| [empty_template](../solutions.demo/empty_template) | The smallest configuration, with a metadata root and a Home form |
| [demo_typeser](../solutions.demo/demo_typeser) | Warehouse documents, registers, the warehouse portal and the Requests MCP workflow |
| [platform/metadata](platform/metadata) and [platform/types](platform/types) | Metadata classes, specification contracts and initialization |
| [platform/runtime](platform/runtime), [platform/ui](platform/ui) and [platform/query](platform/query) | Typed references and paths, materialized forms, Dynamic View lists and filters |
| [platform/configurator](platform/configurator) | Metadata editor, source blocks, site generation and database publication |
| [sql/bootstrap](sql/bootstrap) and [sql/runtime](sql/runtime) | Database setup, typed reads and writes, access policies and registers |
| [java](java) | Spring host, authentication, transport and local file operations |
| [tooling](tooling) and [auth](auth) | Local launcher and Vite tools, and the sign-in page |
| [test](test) | TypeScript, Java, database and generator checks |

Start with the model and form of a single object. [Trace a request](../docs/engineering-tour.md)
