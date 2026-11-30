// Coordinate a prepared local run and its child processes after the launching terminal exits.
import {LauncherPaths, verifiedTools} from './launcher-paths.ts';
import {LauncherCoordinator, assertPortsFree, buildProject, devPlan, javaJob, safeFailure, viteJobs} from './quick-start.ts';
import {preparedTarget, startOwnedPostgres} from './owned-postgres.ts';
import {AppCatalog} from './app-catalog.ts';
import { resolveApplication} from './app-registry.ts';
import {observeFirstStart} from './launcher-first-start.ts';

/** The detached owner survives a terminal closing; losing a client never grants kill authority. */
async function main(): Promise<void> {
    if (!process.send || process.argv.length !== 3) throw new Error('host_private_entry_required');
    const paths = new LauncherPaths(process.argv[2]);
    process.once('message', async message => {
        let coordinator: LauncherCoordinator | null = null;
        try {
            const input = message as {root: string; capability: string};
            if (!input || Object.keys(input).sort().join(',') !== 'capability,root' || input.root !== paths.root) throw new Error('host_private_input_invalid');
            const target = preparedTarget(paths);
            await assertPortsFree(paths,[target.port,...devPlan(paths).ports]);
            coordinator = new LauncherCoordinator(paths,input.capability);
            await coordinator.listen();
            await new Promise<void>((resolve,reject) => process.send!({ok:true,...coordinator!.snapshot()},error => error ? reject(new Error('host_acknowledgement_failed')) : resolve()));
            if (process.connected) process.disconnect!();
            coordinator.assertStartup();
            const tools = verifiedTools(paths);
            await buildProject(coordinator);
            await coordinator.startup(() => startOwnedPostgres(coordinator!,ports => assertPortsFree(paths,ports)));
            coordinator.transition('starting_java');
            await coordinator.add(javaJob(paths,tools,coordinator.runId,coordinator.directory + '/build-receipt.json'));
            for (const job of viteJobs(paths,tools,coordinator.runId)) await coordinator.add(job);
            const registry = new AppCatalog(paths).combined.registry;
            coordinator.firstStartUrls = devPlan(paths).applications.map(key => resolveApplication(registry,'dev',key))
                .filter(app => app.app.requestMode === 'dba')
                .map(app => `http://localhost:${app.target.entryPointId + 1}/?token=1&first_start=${coordinator!.runId}`);
            coordinator.transition('prepared_running','Prepared services; first publication needs the registered configurator action. Publication, runtime and subsequent stop remain to be verified.');
            coordinator.firstStartWorkflow=()=>observeFirstStart(coordinator!);
            await coordinator.observeFirstStart();
        } catch (error) {
            if (coordinator) coordinator.fail(error);
            else if (process.connected) process.send!({ok:false,phase:'failed',code:safeFailure(error),root:paths.root,quickStartReady:false});
            if (process.connected) process.disconnect!();
            // Retain owned state and live children after a partial/unknown startup. No retry or force kill.
            process.exitCode = 1;
        }
    });
}
void main();
