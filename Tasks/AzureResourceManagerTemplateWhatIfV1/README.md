# Azure Resource Manager Template What-If Task

## Overview

This task performs a what-if analysis on Azure Resource Manager (ARM) templates to preview changes before deployment. It shows which resources will be created, modified, or deleted without actually deploying anything.

## Features

- **Preview Changes**: See what changes would be made without deploying
- **Colored Output**: Visual representation of changes (create, modify, delete)
- **Output Variables**: Access change counts programmatically
- **Multiple Scopes**: Supports Resource Group, Subscription, and Management Group scopes
- **Bicep Support**: Works with both ARM JSON templates and Bicep files

## Output Variables

The task creates the following output variables (prefix configurable via `whatIfOutputVariable` input):

- `$(prefix).CreatedCount` - Number of resources that will be created
- `$(prefix).ModifiedCount` - Number of resources that will be modified
- `$(prefix).DeletedCount` - Number of resources that will be deleted
- `$(prefix).NoChangeCount` - Number of resources with no changes
- `$(prefix).TotalChanges` - Total number of resources that will change
- `$(prefix).FullOutput` - Complete what-if result as JSON

## Example Usage

```yaml
- task: AzureResourceManagerTemplateWhatIf@1
  inputs:
    deploymentScope: 'Resource Group'
    azureResourceManagerConnection: 'MyAzureConnection'
    subscriptionId: '$(subscriptionId)'
    resourceGroupName: 'MyResourceGroup'
    location: 'East US'
    templateLocation: 'Linked artifact'
    csmFile: '$(System.DefaultWorkingDirectory)/template.json'
    csmParametersFile: '$(System.DefaultWorkingDirectory)/parameters.json'
    whatIfOutputVariable: 'WhatIfOutput'

- script: |
    echo "Resources to create: $(WhatIfOutput.CreatedCount)"
    echo "Resources to modify: $(WhatIfOutput.ModifiedCount)"
    echo "Resources to delete: $(WhatIfOutput.DeletedCount)"
  displayName: 'Display What-If Results'
```

## Inputs

All inputs from AzureResourceManagerTemplateDeployment are supported except:
- `action` (removed - always performs what-if)
- `deploymentMode` (removed - always uses Incremental mode for what-if)
- `deploymentOutputs` (removed - use what-if specific output variables instead)

New inputs:
- `whatIfResultFormat`: Format of the result (ResourceIdOnly or FullResourcePayloads)
- `whatIfOutputVariable`: Prefix for output variables (default: "WhatIfOutput")

## Requirements

- Azure Resource Manager service connection
- Appropriate permissions to read resources in the target scope

## Color Output Legend

- 🟢 **Green (+)**: Resources that will be created
- 🟡 **Yellow (~)**: Resources that will be modified
- 🔴 **Red (-)**: Resources that will be deleted
- ⚪ **Gray (○)**: Resources with no changes
