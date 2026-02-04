import tl = require("azure-pipelines-task-lib/task");
import path = require("path");

import armDeployTaskParameters = require("./models/TaskParameters");
import resourceGroup = require("./operations/ResourceGroup");
import armResource = require("azure-pipelines-tasks-azure-arm-rest/azure-arm-resource");
import armManagementGroup = require("azure-pipelines-tasks-azure-arm-rest/azure-arm-management-group");
import armSubscription = require("azure-pipelines-tasks-azure-arm-rest/azure-arm-subscription");

import { DeploymentParameters } from "./operations/DeploymentParameters";
import { DeploymentScopeBase } from "./operations/DeploymentScopeBase";

function run(): Promise<void> {
    var taskParameters = new armDeployTaskParameters.TaskParameters();
    return taskParameters.getTaskParameters().then((taskParameters) => {

        //Telemetry
        var deploymentScopeTelemetry = {
            deploymentScope: taskParameters.deploymentScope
        };
        console.log("##vso[telemetry.publish area=TaskDeploymentMethod;feature=AzureResourceManagerTemplateWhatIf]" + JSON.stringify(deploymentScopeTelemetry));

        if(taskParameters.deploymentScope === "Management Group"){
            var deploymentParameters = new DeploymentParameters({}, taskParameters.location);
            var managementGroupOperationsController = new DeploymentScopeBase(
                new armManagementGroup.ManagementGroupManagementClient(
                    taskParameters.credentials,
                    taskParameters.managementGroupId),
                taskParameters,
                deploymentParameters);
            return managementGroupOperationsController.whatIf();
        }
        else if(taskParameters.deploymentScope === "Subscription") {
            var deploymentParameters = new DeploymentParameters({}, taskParameters.location);
            var subscriptionOperationsController = new DeploymentScopeBase(
                new armSubscription.SubscriptionManagementClient(
                    taskParameters.credentials,
                    taskParameters.subscriptionId),
                taskParameters,
                deploymentParameters);
            return subscriptionOperationsController.whatIf();
        }
        var resourceGroupOperationsController = new resourceGroup.ResourceGroup(
            new armResource.ResourceManagementClient(
                taskParameters.credentials,
                taskParameters.resourceGroupName,
                taskParameters.subscriptionId),
            taskParameters);
        return resourceGroupOperationsController.whatIf();
    });
}

var taskManifestPath = path.join(__dirname, "task.json");
tl.debug("Setting resource path to " + taskManifestPath);
tl.setResourcePath(taskManifestPath);
tl.setResourcePath(path.join( __dirname, 'node_modules/azure-pipelines-tasks-azure-arm-rest/module.json'), true);

run().then((result) =>
   tl.setResult(tl.TaskResult.Succeeded, "")
).catch((error) => {
    tl.error(tl.loc("TroubleshootingGuide"));
    tl.setResult(tl.TaskResult.Failed, error)
});
