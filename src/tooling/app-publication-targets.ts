import type {AppRegistry} from './app-registry';

/** Shared by Home and the CLI: only sites available in this environment. */
export function configurationPublicationTargets(registry: AppRegistry, environment: string, schema: string): string[] {
    const deployment = registry.environments[environment];
    if (!deployment || !registry.schemas[schema]?.targets[environment]) throw new Error('Unknown configuration/environment');
    return Object.keys(registry.applications).filter(key => {
        const app = registry.applications[key];
        const target = app.targets[environment];
        return app.schema === schema && app.requestMode !== 'dba' && app.requestMode !== 'auth'
            && !Object.values(registry.assets).some(asset => asset.application === key)
            && app.actions.includes('publish') && target?.profiles.includes(deployment.authoringProfile)
            && (!deployment.runtimeProfile || target.profiles.includes(deployment.runtimeProfile));
    });
}
