# Trace a request from the form to PostgreSQL

Use **Requests** on the main demo site to follow one record through the stack.

| Step | What happens | Owning source |
| --- | --- | --- |
| 1. Open a draft | The catalog defines a 100-character title, a typed reference to a status and a typed reference to the requester. The default status is **New**. | [Request model](../solutions.demo/demo_typeser/md.tsx) |
| 2. Edit it | `path_$.description$` binds the Title control to the draft. The status picker selects a `Ref<demo_request_state>`. The requester is read-only in the form. | [Object form](../solutions.demo/demo_typeser/forms/demo_request$form_object.tsx) |
| 3. Save it | The standard command submits the draft through the platform writer. The configuration's BeforeWrite handler checks the edit grant, title and status. On creation the server assigns the current user as requester. | [Write handler](../solutions.demo/demo_typeser/triggers/demo_request$write-before_write.sql) |
| 4. Read it back | The Requests list reads under PostgreSQL row-level security. Its configuration policy restricts visibility to the current request owner. | [Read policy](../solutions.demo/demo_typeser/triggers/demo_request$read-rls_select_permissive.sql) |

First publication creates an application user for the technical administrator and grants that user permission to edit their own requests. The permission lives in an independent register. The integration site's `create_request` operation uses the ordinary object writer, so the same application rule applies there. [Initializer](../solutions.demo/demo_typeser/triggers/initialize-on_configuration_saved.sql) · [Integration write](../solutions.demo/demo_typeser/triggers/create_request-api.sql)
