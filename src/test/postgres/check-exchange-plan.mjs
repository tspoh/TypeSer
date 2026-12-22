import assert from 'node:assert/strict';
import {loadWithoutPlans,loadWithPlans,loadMessages} from './exchange/load-mode.mjs';
import {ribGroups,ribObjects,ribNoHandler} from './exchange/rib-items.mjs';
import {ordinaryDelete,ordinaryReplace} from './exchange/ordinary-sets.mjs';
import {nodeVersions} from './exchange/node-version.mjs';
import {nodeCodes} from './exchange/node-code.mjs';
import {readModes} from './exchange/read-mode.mjs';
import {activeNodes} from './exchange/active-nodes.mjs';
import {addNode,renamePeer} from './exchange/third-node.mjs';
import {receiptStages} from './exchange/receipt-events.mjs';
import {ordinaryRow} from './exchange/ordinary-row.mjs';
import {definitionTypes,loadedDocuments,emptyFields,periodRules} from './exchange/object-rules.mjs';
import {wrapRead,restartPhases,readVersions,readDeletions,sameGroup,nestedGroup,nestedRecorder} from './exchange/read-writes.mjs';
import {preflight} from './exchange/stand.mjs';
import {planGraph,releaseUpgrade} from './exchange/plan-graph.mjs';
import {releaseCancellation,cancelTransitions} from './exchange/release-cancel.mjs';
import {nodeOwners,nodeBlobs} from './exchange/node-local.mjs';
import {saveAndExchange} from './exchange/save-style.mjs';
import {integers,dictionaries} from './exchange/typed-selection.mjs';
import {restoredGrants} from './exchange/plan-grants.mjs';
import {contractHistory,planRemoval} from './exchange/ddl.mjs';
import {clientNodes} from './exchange/client-nodes.mjs';
import {nodePolicy} from './exchange/node-policy.mjs';
import {generation,projection} from './exchange/generation.mjs';
import {compatibility} from './exchange/publication.mjs';
import {migrationJdbc,migrationData,migrationFresh,migrationRefusals,migrationRestore} from './exchange/migration.mjs';
import {migrationInterrupt,migrationRaces} from './exchange/migration-races.mjs';
import {contentMembership,contentTypes,contentTransit} from './exchange/content.mjs';
import {contentForm} from './exchange/content-form.mjs';
import {contentRaces} from './exchange/content-races.mjs';
import {rename,shadow,removal} from './exchange/ddl.mjs';
import {recipients,exclude} from './exchange/events.mjs';
import {
    noHistory,registrations,registrationArrays,arrayFilters,filters,numbers,fileBoundary,localSelection,localNumbers,nodeNumbers,activeRemovals,republish,duplicate,repeats,conflict,
} from './exchange/registration.mjs';
import {replayBoundary,atomic,raw,parameters,access,ackRights} from './exchange/boundary.mjs';
import {ordering,oldBody,sameChange,regressions,fileRetry} from './exchange/sequence.mjs';
import {activation,cancellation,reconnect,rotation,transient,unusable} from './exchange/cycles.mjs';
import {activeSelections,fileNumbers,selectionRights,multiSelections,serverSelection,selectionForms,repeatedSets,emptyPhases} from './exchange/selections.mjs';
import {phases,rollback,ignored} from './exchange/transactions.mjs';
import {identifiers,orderingWrites,nodeVsRegistration,writers} from './exchange/concurrent.mjs';
import {plans,uniqueness} from './exchange/indexes.mjs';
import {exhaustion,sufficient} from './exchange/limits.mjs';
import {replacementOrder} from './exchange/replacement-order.mjs';
import {identity,obstruction,protection,masters} from './exchange/nodes.mjs';
import {ring,residual,families,settlement} from './exchange/deletions.mjs';
import {
    dimensions,registerSender,visibility,movement,departures,replacements,groupRefusals,editor,overlap,calendar,
} from './exchange/groups.mjs';
import {setWrite,movementRows} from './exchange/set-write.mjs';
import {setFilters,typedFilters} from './exchange/set-filters.mjs';
import {wholeRegister} from './exchange/whole-register.mjs';
import {stableOrder} from './exchange/sorting.mjs';
import {
    projections,movementOrder,ownership,setVisibility,cascades,setConflict,guardedDocument,bothDirections,
} from './exchange/sets.mjs';
import {
    offlineMovements,noInference,sendEvents,isolatedSets,
} from './exchange/presence.mjs';
import {
    ribAuto,ribReturn,crossed,
} from './exchange/recovery.mjs';
import {deliveryOrder,contentOrder,keyOrder,groupOrder} from './exchange/plan-order.mjs';
import {precision,references,malformed,typeValues,fidelity,preferences} from './exchange/wire.mjs';
import {forwardParent,emptyOwners,hierarchyCycles,sameCode,applicability} from './exchange/hierarchy.mjs';
import {changeDefinition,externalAssignments,competingAssignment,propertyChoices} from './exchange/characteristics.mjs';
import {predefinedNames,protectedDeletion,orphanIdentity} from './exchange/identities.mjs';
import {groupContracts,referenceContracts,differentSettings,domains,remap,invalidFields} from './exchange/contracts.mjs';
import {queueNames,components,tupleWidth,restrictedContent} from './exchange/storage.mjs';
import {translation} from './exchange/translation.mjs';
import {concurrentWrites} from './exchange/locks/regression.mjs';

// The default run always covers all platform scenarios. Individual group
// names are useful while debugging an assertion against disposable schemas.
const cases={
    loadWithoutPlans,loadWithPlans,loadMessages,
    loadedDocuments,definitionTypes,emptyFields,periodRules,ordinaryRow,
    wrapRead,restartPhases,readVersions,readDeletions,sameGroup,nestedGroup,nestedRecorder,
    generation,projection,nodePolicy,
    clientNodes,
    contractHistory,planRemoval,restoredGrants,
    integers,dictionaries,
    saveAndExchange,
    nodeOwners,nodeBlobs,
    planGraph,releaseUpgrade,releaseCancellation,cancelTransitions,
    compatibility,
    migrationJdbc,migrationData,migrationFresh,migrationRefusals,migrationRestore,migrationInterrupt,migrationRaces,
    rename,shadow,removal,
    contentMembership,contentTypes,contentTransit,contentRaces,contentForm,
    recipients,exclude,
    noHistory,registrations,registrationArrays,arrayFilters,filters,numbers,fileBoundary,localSelection,localNumbers,nodeNumbers,activeRemovals,republish,duplicate,repeats,conflict,
    replayBoundary,atomic,raw,parameters,access,ackRights,
    ordering,oldBody,sameChange,readModes,regressions,fileRetry,
    activation,cancellation,reconnect,rotation,transient,unusable,
    phases,emptyPhases,activeSelections,fileNumbers,selectionRights,multiSelections,serverSelection,selectionForms,repeatedSets,rollback,ignored,
    identifiers,orderingWrites,nodeVsRegistration,writers,
    plans,uniqueness,
    exhaustion,sufficient,
    replacementOrder,identity,obstruction,protection,masters,nodeCodes,nodeVersions,activeNodes,addNode,renamePeer,
    ring,residual,families,settlement,
    dimensions,registerSender,visibility,movement,departures,replacements,groupRefusals,editor,overlap,calendar,
    setFilters,typedFilters,wholeRegister,setWrite,movementRows,ordinaryReplace,ordinaryDelete,stableOrder,
    projections,movementOrder,ownership,setVisibility,cascades,setConflict,guardedDocument,bothDirections,
    offlineMovements,noInference,sendEvents,isolatedSets,
    deliveryOrder,contentOrder,keyOrder,groupOrder,ribAuto,ribReturn,crossed,
    receiptStages,ribGroups,ribObjects,ribNoHandler,
    precision,references,malformed,typeValues,fidelity,preferences,
    forwardParent,emptyOwners,hierarchyCycles,sameCode,applicability,
    changeDefinition,externalAssignments,competingAssignment,propertyChoices,
    predefinedNames,protectedDeletion,orphanIdentity,
    groupContracts,referenceContracts,differentSettings,domains,remap,invalidFields,
    queueNames,components,tupleWidth,restrictedContent,
    translation,concurrentWrites,
};
const args=process.argv.slice(2);
if (args[0]==='--preflight') {
    assert.deepEqual(args,['--preflight']);
    preflight();
} else {
    const names=args.length?args:Object.keys(cases);
    assert(names.every(k=>Object.hasOwn(cases,k)) && new Set(names).size===names.length);
    const t=preflight();
    for (const k of names) {
        const start=Date.now();
        console.log(new Date().toISOString(),'START',k,t.run);
        await cases[k](t);
        console.log(new Date().toISOString(),'PASS',k,Date.now()-start,'ms');
    }
    const last=preflight(false);
    assert.deepEqual(last.oids,t.oids);
    console.log('Completed',t.run,names.join(', '));
}
