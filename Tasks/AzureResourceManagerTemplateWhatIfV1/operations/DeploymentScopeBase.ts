import tl = require("azure-pipelines-task-lib/task");

import armDeployTaskParameters = require("../models/TaskParameters");
import armResource = require("azure-pipelines-tasks-azure-arm-rest/AzureServiceClientBase");
import utils = require("./Utils");
import { sleepFor } from 'azure-pipelines-tasks-azure-arm-rest/webClient';
import { DeploymentParameters } from "./DeploymentParameters";
import azureGraph = require("azure-pipelines-tasks-azure-arm-rest/azure-graph");

export class DeploymentScopeBase {
    protected deploymentParameters: DeploymentParameters;
    protected taskParameters: armDeployTaskParameters.TaskParameters;
    protected armClient: armResource.AzureServiceClientBase;
    private _spnName: string;
    constructor(armClient: armResource.AzureServiceClientBase, taskParameters: armDeployTaskParameters.TaskParameters, deploymentParameters?: DeploymentParameters) {
        this.taskParameters = taskParameters;
        this.armClient = armClient;
        this.deploymentParameters = deploymentParameters;
        this._spnName = null;
    }

    public async deploy(): Promise<void> {
        await this.createTemplateDeployment();
        utils.deleteGeneratedFiles()
    }

    public async whatIf(): Promise<void> {
        await this.performWhatIf();
        utils.deleteGeneratedFiles()
    }

    protected async createTemplateDeployment() {
        console.log(tl.loc("CreatingTemplateDeployment"));
        var params: DeploymentParameters;
        if (this.taskParameters.templateLocation === "Linked artifact") {
            params = await utils.getDeploymentDataForLinkedArtifact(this.taskParameters);
        } else if (this.taskParameters.templateLocation === "URL of the file") {
            params = await utils.getDeploymentObjectForPublicURL(this.taskParameters);
        } else {
            throw new Error(tl.loc("InvalidTemplateLocation"));
        }

        if(!!this.deploymentParameters){
            params.location = this.deploymentParameters.location;
        }

        this.deploymentParameters = params;
        await this.performAzureDeployment(3);
    }

    protected async performAzureDeployment(retryCount = 0): Promise<void> {
        if(!this._spnName && this.taskParameters.authScheme == "ServicePrincipal") {
            this._spnName = await this.getServicePrincipalName();
        }

        if (this.deploymentParameters.properties["mode"] === "Validation") {
            this.deploymentParameters.properties["mode"] = "Incremental";
            return this.validateDeployment();
        } else {
            try {
                await this.validateDeployment();
            } catch (error) {
                tl.warning(tl.loc("TemplateValidationFailure", error));
            }
            console.log(tl.loc("StartingDeployment"));
            return new Promise<void>((resolve, reject) => {
                this.taskParameters.deploymentName = this.taskParameters.deploymentName || utils.createDeploymentName(this.taskParameters);
                console.log(tl.loc("LogDeploymentName", this.taskParameters.deploymentName));
                this.armClient.deployments.createOrUpdate(this.taskParameters.deploymentName, this.deploymentParameters, (error, result, request, response) => {
                    if (error) {
                        if(this.taskParameters.deploymentScope === "Resource Group" && error.code == "ResourceGroupNotFound" && retryCount > 0){
                            return this.waitAndPerformAzureDeployment(retryCount);
                        }
                        utils.writeDeploymentErrors(this.taskParameters, error);
                        this.checkAndPrintPortalDeploymentURL((!!result && !!result.error) ? result.error : error);
                        this.printServicePrincipalRoleAssignmentError(error);
                        return reject(tl.loc("CreateTemplateDeploymentFailed"));
                    }

                    console.log(tl.loc("CreateTemplateDeploymentSucceeded"));
                    resolve();
                });
            });
        }
    }

    private printServicePrincipalRoleAssignmentError(error: any) {
        if(!!error && error.statusCode == 403) {
            if(this.taskParameters.authScheme == "ServicePrincipal") {
                if(this.taskParameters.deploymentScope == "Resource Group") {
                    tl.error(tl.loc("ServicePrincipalRoleAssignmentDetails", this._spnName, this.taskParameters.resourceGroupName));
                } else if(this.taskParameters.deploymentScope == "Subscription") {
                    tl.error(tl.loc("ServicePrincipalRoleAssignmentDetails", this._spnName, this.taskParameters.subscriptionId));
                } else if(this.taskParameters.deploymentScope == "Management Group") {
                    tl.error(tl.loc("ServicePrincipalRoleAssignmentDetails", this._spnName, this.taskParameters.managementGroupId));    
                }
            } else if(this.taskParameters.authScheme == "ManagedServiceIdentity") {
                tl.error(tl.loc("ManagedServiceIdentityDetails", this.taskParameters.resourceGroupName));    
            }
        }
    }

    protected async getServicePrincipalName(): Promise<string> {
        try {
            var graphClient: azureGraph.GraphManagementClient = new azureGraph.GraphManagementClient(this.taskParameters.graphCredentials);
            var servicePrincipalObject = await graphClient.servicePrincipals.GetServicePrincipal(null);
            return !!servicePrincipalObject ? servicePrincipalObject.appDisplayName : "";    
        } catch (error) {
            tl.debug(tl.loc("ServicePrincipalFetchFailed", (error.message || error)));
            return "";
        }
    }

    protected checkAndPrintPortalDeploymentURL(error: any) {
        if((this.taskParameters.deploymentScope == "Resource Group" || this.taskParameters.deploymentScope == "Subscription") && (!!error && (error.statusCode < 400 || error.statusCode >= 500))) {
            let url = this.getAzurePortalDeploymentURL();
            if(url != null) {
                tl.error(tl.loc("FindMoreDeploymentDetailsAzurePortal", this.getAzurePortalDeploymentURL()));
            }
        }
    }

    private getAzurePortalDeploymentURL() {
        try {
            let portalUrl = this.taskParameters.endpointPortalUrl ? this.taskParameters.endpointPortalUrl : "https://portal.azure.com";
            portalUrl += "/#blade/HubsExtension/DeploymentDetailsBlade/overview/id/";
    
            let subscriptionSpecificURL = "/subscriptions/" + this.taskParameters.subscriptionId;
            if(this.taskParameters.deploymentScope == "Resource Group") {
                subscriptionSpecificURL += "/resourceGroups/" + this.taskParameters.resourceGroupName;
            }
    
            subscriptionSpecificURL += "/providers/Microsoft.Resources/deployments/" + this.taskParameters.deploymentName;
    
            return portalUrl + subscriptionSpecificURL.replace(/\//g, '%2F');
        } catch (error) {
            tl.error(error);
            return null;
        }
    }

    protected validateDeployment(): Promise<void> {
        return new Promise<void>((resolve, reject) => {
            console.log(tl.loc("StartingValidation"));
            if(!(!!this.deploymentParameters.properties["mode"] && (this.deploymentParameters.properties["mode"] === "Complete" || this.deploymentParameters.properties["mode"] === "Incremental")))
            {
                this.deploymentParameters.properties["mode"] = "Incremental";
            }
            this.taskParameters.deploymentName = this.taskParameters.deploymentName || utils.createDeploymentName(this.taskParameters);
            console.log(tl.loc("LogDeploymentName", this.taskParameters.deploymentName));
            this.armClient.deployments.validate(this.taskParameters.deploymentName, this.deploymentParameters, (error, result, request, response) => {
                if (error) {
                    return reject(tl.loc("CreateTemplateDeploymentValidationFailed", utils.getError(error)));
                }
                if (result.error) {
                    utils.writeDeploymentErrors(this.taskParameters, result.error);
                    return reject(tl.loc("CreateTemplateDeploymentFailed"));
                } else {
                    console.log(tl.loc("ValidDeployment"));
                    resolve();
                }
            });
        });
    }

    private async waitAndPerformAzureDeployment(retryCount): Promise<void> {
        await sleepFor(3);
        return this.performAzureDeployment(retryCount - 1);
    }

    protected async performWhatIf(): Promise<void> {
        console.log(tl.loc("CreatingTemplateDeployment"));
        var params: DeploymentParameters;
        if (this.taskParameters.templateLocation === "Linked artifact") {
            params = await utils.getDeploymentDataForLinkedArtifact(this.taskParameters);
        } else if (this.taskParameters.templateLocation === "URL of the file") {
            params = await utils.getDeploymentObjectForPublicURL(this.taskParameters);
        } else {
            throw new Error(tl.loc("InvalidTemplateLocation"));
        }

        if(!!this.deploymentParameters){
            params.location = this.deploymentParameters.location;
        }

        this.deploymentParameters = params;
        this.deploymentParameters.properties["mode"] = "Incremental";
        
        return new Promise<void>((resolve, reject) => {
            this.taskParameters.deploymentName = this.taskParameters.deploymentName || utils.createDeploymentName(this.taskParameters);
            console.log(tl.loc("LogDeploymentName", this.taskParameters.deploymentName));
            console.log(tl.loc("StartingWhatIf"));
            
            // Add whatIfSettings to deployment parameters
            const whatIfParams = {
                ...this.deploymentParameters,
                properties: {
                    ...this.deploymentParameters.properties,
                    whatIfSettings: {
                        resultFormat: this.taskParameters.whatIfResultFormat
                    }
                }
            };
            
            // Use the internal invokeRequest method to make the what-if API call
            const apiVersion = '2021-04-01';
            const requestOptions: any = {
                httpMethod: 'POST',
                pathTemplate: '{subscriptionId}/providers/Microsoft.Resources/deployments/{deploymentName}/whatIf',
                queryParameters: {
                    'api-version': apiVersion
                },
                pathParameters: {
                    subscriptionId: this.taskParameters.subscriptionId,
                    deploymentName: this.taskParameters.deploymentName
                },
                requestBody: whatIfParams,
                deserializationMapper: null
            };
            
            // For resource group scope, adjust the path
            if (this.taskParameters.deploymentScope === "Resource Group") {
                requestOptions.pathTemplate = '{subscriptionId}/resourcegroups/{resourceGroupName}/providers/Microsoft.Resources/deployments/{deploymentName}/whatIf';
                requestOptions.pathParameters.resourceGroupName = this.taskParameters.resourceGroupName;
            } else if (this.taskParameters.deploymentScope === "Management Group") {
                requestOptions.pathTemplate = 'providers/Microsoft.Management/managementGroups/{managementGroupId}/providers/Microsoft.Resources/deployments/{deploymentName}/whatIf';
                requestOptions.pathParameters = {
                    managementGroupId: this.taskParameters.managementGroupId,
                    deploymentName: this.taskParameters.deploymentName
                };
                delete requestOptions.pathParameters.subscriptionId;
            }
            
            // Call the ARM API using the client's request infrastructure
            this.callWhatIfAPI(whatIfParams).then((result) => {
                if (result && result.status === "Succeeded") {
                    this.processWhatIfResult(result);
                    console.log(tl.loc("WhatIfSucceeded"));
                    resolve();
                } else if (result && result.status === "Failed") {
                    utils.writeDeploymentErrors(this.taskParameters, result.error || result);
                    return reject(tl.loc("WhatIfFailed"));
                } else {
                    return reject(tl.loc("WhatIfFailed"));
                }
            }).catch((error) => {
                utils.writeDeploymentErrors(this.taskParameters, error);
                this.printServicePrincipalRoleAssignmentError(error);
                return reject(tl.loc("WhatIfFailed"));
            });
        });
    }
    
    private async callWhatIfAPI(whatIfParams: any): Promise<any> {
        // Build the what-if endpoint URL
        let whatIfUrl = '';
        const apiVersion = '2021-04-01';
        
        if (this.taskParameters.deploymentScope === "Resource Group") {
            whatIfUrl = `subscriptions/${this.taskParameters.subscriptionId}/resourcegroups/${this.taskParameters.resourceGroupName}/providers/Microsoft.Resources/deployments/${this.taskParameters.deploymentName}/whatIf?api-version=${apiVersion}`;
        } else if (this.taskParameters.deploymentScope === "Subscription") {
            whatIfUrl = `subscriptions/${this.taskParameters.subscriptionId}/providers/Microsoft.Resources/deployments/${this.taskParameters.deploymentName}/whatIf?api-version=${apiVersion}`;
        } else if (this.taskParameters.deploymentScope === "Management Group") {
            whatIfUrl = `providers/Microsoft.Management/managementGroups/${this.taskParameters.managementGroupId}/providers/Microsoft.Resources/deployments/${this.taskParameters.deploymentName}/whatIf?api-version=${apiVersion}`;
        }
        
        // Use the armClient's internal HTTP client to make the request
        const httpClient = (this.armClient as any)._client;
        const requestUrl = (this.armClient as any).baseUri + '/' + whatIfUrl;
        
        tl.debug(`What-if URL: ${requestUrl}`);
        
        const response = await httpClient.post(requestUrl, JSON.stringify(whatIfParams), {
            'Content-Type': 'application/json'
        });
        
        if (response.statusCode === 200) {
            return JSON.parse(response.body);
        } else if (response.statusCode === 202) {
            // Async operation - poll for result
            const locationUrl = response.headers['location'] || response.headers['azure-asyncoperation'];
            if (locationUrl) {
                return await this.pollWhatIfOperation(locationUrl, httpClient);
            }
        }
        
        throw new Error(`What-if API call failed with status ${response.statusCode}: ${response.body}`);
    }
    
    private async pollWhatIfOperation(locationUrl: string, httpClient: any): Promise<any> {
        const maxRetries = 60;
        const retryInterval = 5; // 5 seconds
        
        for (let i = 0; i < maxRetries; i++) {
            await sleepFor(retryInterval);
            
            tl.debug(`Polling what-if operation: ${locationUrl}`);
            const response = await httpClient.get(locationUrl);
            
            if (response.statusCode === 200) {
                const result = JSON.parse(response.body);
                if (result.status === "Succeeded" || result.status === "Failed") {
                    return result;
                }
                // Continue polling if still in progress
            } else {
                throw new Error(`Polling failed with status ${response.statusCode}`);
            }
        }
        
        throw new Error("What-if operation timed out");
    }

    private processWhatIfResult(result: any): void {
        const changes = result.changes || [];
        
        let createdCount = 0;
        let modifiedCount = 0;
        let deletedCount = 0;
        let noChangeCount = 0;
        
        // ANSI color codes
        const colors = {
            reset: '\x1b[0m',
            green: '\x1b[32m',
            yellow: '\x1b[33m',
            red: '\x1b[31m',
            cyan: '\x1b[36m',
            gray: '\x1b[90m'
        };
        
        console.log('\n' + colors.cyan + '═══════════════════════════════════════════════════════════' + colors.reset);
        console.log(colors.cyan + '                    WHAT-IF ANALYSIS RESULTS                    ' + colors.reset);
        console.log(colors.cyan + '═══════════════════════════════════════════════════════════' + colors.reset + '\n');
        
        changes.forEach((change: any) => {
            const resourceId = change.resourceId || 'Unknown';
            const changeType = change.changeType || 'Unknown';
            
            let colorCode = colors.gray;
            let symbol = '○';
            
            switch(changeType.toLowerCase()) {
                case 'create':
                    createdCount++;
                    colorCode = colors.green;
                    symbol = '+';
                    break;
                case 'modify':
                    modifiedCount++;
                    colorCode = colors.yellow;
                    symbol = '~';
                    break;
                case 'delete':
                    deletedCount++;
                    colorCode = colors.red;
                    symbol = '-';
                    break;
                case 'nochange':
                case 'ignore':
                    noChangeCount++;
                    colorCode = colors.gray;
                    symbol = '○';
                    break;
            }
            
            console.log(`${colorCode}${symbol} [${changeType}]${colors.reset} ${resourceId}`);
            
            if (change.delta && Array.isArray(change.delta)) {
                change.delta.forEach((delta: any) => {
                    console.log(`  ${colorCode}  • ${delta.path}: ${JSON.stringify(delta.propertyChanges || delta)}${colors.reset}`);
                });
            }
        });
        
        console.log('\n' + colors.cyan + '───────────────────────────────────────────────────────────' + colors.reset);
        console.log(colors.cyan + '                         SUMMARY                                ' + colors.reset);
        console.log(colors.cyan + '───────────────────────────────────────────────────────────' + colors.reset);
        console.log(`${colors.green}  ✓ Resources to create: ${createdCount}${colors.reset}`);
        console.log(`${colors.yellow}  ⚠ Resources to modify: ${modifiedCount}${colors.reset}`);
        console.log(`${colors.red}  ✗ Resources to delete: ${deletedCount}${colors.reset}`);
        console.log(`${colors.gray}  ○ Resources unchanged: ${noChangeCount}${colors.reset}`);
        console.log(colors.cyan + '═══════════════════════════════════════════════════════════' + colors.reset + '\n');
        
        // Set output variables
        const varPrefix = this.taskParameters.whatIfOutputVariable;
        console.log(`##vso[task.setvariable variable=${varPrefix}.CreatedCount;]${createdCount}`);
        console.log(`##vso[task.setvariable variable=${varPrefix}.ModifiedCount;]${modifiedCount}`);
        console.log(`##vso[task.setvariable variable=${varPrefix}.DeletedCount;]${deletedCount}`);
        console.log(`##vso[task.setvariable variable=${varPrefix}.NoChangeCount;]${noChangeCount}`);
        console.log(`##vso[task.setvariable variable=${varPrefix}.TotalChanges;]${createdCount + modifiedCount + deletedCount}`);
        console.log(`##vso[task.setvariable variable=${varPrefix}.FullOutput;]${JSON.stringify(result)}`);
        
        console.log(tl.loc("WhatIfVariablesSet", varPrefix));
    }
}
