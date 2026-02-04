# Azure Resource Manager Template What-If Task - Summary

## Task Created Successfully ✓

I've successfully created the `AzureResourceManagerTemplateWhatIfV1` task by copying and modifying `AzureResourceManagerTemplateDeploymentV3`.

## Changes Made

### 1. Task Configuration (`task.json`)
- **New Task ID**: `1D711FF7-E676-47E2-8B9E-FE311C131F9F`
- **Name**: `AzureResourceManagerTemplateWhatIf`
- **Friendly Name**: "ARM template what-if"
- **Version**: 1.0.0
- **Removed Inputs**:
  - `action` (always performs what-if, never deploys or deletes)
  - `deploymentMode` (always uses Incremental for what-if)
  - `deploymentOutputs` (replaced with what-if specific outputs)
  - `useWithoutJSON` (not applicable)
- **New Inputs**:
  - `whatIfResultFormat`: Choose between "ResourceIdOnly" or "FullResourcePayloads"
  - `whatIfOutputVariable`: Prefix for output variables (default: "WhatIfOutput")
- **New Messages**:
  - `StartingWhatIf`
  - `WhatIfSucceeded`
  - `WhatIfFailed`
  - `WhatIfVariablesSet`

### 2. Task Parameters (`models/TaskParameters.ts`)
- Removed: `action`, `deploymentMode`, `deploymentOutputs`, `useWithoutJSON`
- Added: `whatIfResultFormat`, `whatIfOutputVariable`
- Updated location validation to always require location (no conditional based on action)

### 3. Main Entry Point (`main.ts`)
- Removed switch statement for actions (deploy vs delete)
- All scopes (Resource Group, Subscription, Management Group) now call `whatIf()` method

### 4. Deployment Operations (`operations/DeploymentScopeBase.ts`)
- **New Method**: `whatIf()` - Entry point for what-if operations
- **New Method**: `performWhatIf()` - Core what-if logic
  - Makes REST API calls to Azure's what-if endpoint
  - Handles async polling for long-running operations
  - Supports all deployment scopes (RG, Subscription, Management Group)
- **New Method**: `callWhatIfAPI()` - Builds and executes the what-if REST call
- **New Method**: `pollWhatIfOperation()` - Polls async operations until completion
- **New Method**: `processWhatIfResult()` - Processes and displays results with:
  - **Colored Console Output**:
    - 🟢 Green (+) for resources to be created
    - 🟡 Yellow (~) for resources to be modified
    - 🔴 Red (-) for resources to be deleted
    - ⚪ Gray (○) for resources with no changes
  - **Beautiful formatted summary table**
  - **Pipeline Variables**:
    - `$(prefix).CreatedCount`
    - `$(prefix).ModifiedCount`
    - `$(prefix).DeletedCount`
    - `$(prefix).NoChangeCount`
    - `$(prefix).TotalChanges`
    - `$(prefix).FullOutput` (complete JSON result)
- Cleaned up `performAzureDeployment()` to remove deployment output handling

### 5. Resource Group Operations (`operations/ResourceGroup.ts`)
- Added `whatIf()` method that creates RG if needed, then performs what-if

### 6. Utilities (`operations/Utils.ts`)
- Changed `deploymentMode` references to hardcoded "Incremental" (what-if always uses incremental)

### 7. Package Configuration (`package.json`)
- Updated `name` to "AzureResourceManagerTemplateWhatIf"
- Updated build scripts to reference `AzureResourceManagerTemplateWhatIfV1`

### 8. Documentation (`README.md`)
- Created new README with:
  - Overview of what-if functionality
  - Output variables documentation
  - Example usage in YAML pipeline
  - Color output legend
  - Requirements and differences from deployment task

## Output Variables

The task sets the following pipeline variables (configurable prefix):

```yaml
$(WhatIfOutput.CreatedCount)    # Number of resources to create
$(WhatIfOutput.ModifiedCount)   # Number of resources to modify
$(WhatIfOutput.DeletedCount)    # Number of resources to delete
$(WhatIfOutput.NoChangeCount)   # Number of resources unchanged
$(WhatIfOutput.TotalChanges)    # Total resources that will change
$(WhatIfOutput.FullOutput)      # Complete JSON result
```

## Example Pipeline Usage

```yaml
- task: AzureResourceManagerTemplateWhatIf@1
  inputs:
    deploymentScope: 'Resource Group'
    azureResourceManagerConnection: 'MyConnection'
    subscriptionId: '$(subscriptionId)'
    resourceGroupName: 'MyResourceGroup'
    location: 'East US'
    templateLocation: 'Linked artifact'
    csmFile: 'template.json'
    csmParametersFile: 'parameters.json'
    whatIfOutputVariable: 'WhatIfOutput'

- script: |
    echo "Resources to create: $(WhatIfOutput.CreatedCount)"
    echo "Resources to modify: $(WhatIfOutput.ModifiedCount)"
    echo "Resources to delete: $(WhatIfOutput.DeletedCount)"
    
    # Fail if any resources would be deleted
    if [ $(WhatIfOutput.DeletedCount) -gt 0 ]; then
      echo "##vso[task.logissue type=error]What-if shows resources will be deleted!"
      exit 1
    fi
  displayName: 'Validate What-If Results'
```

## Build Status

✅ TypeScript compilation successful
✅ Dependencies installed
✅ Task structure validated

## Next Steps for Deployment

To deploy this task to Azure DevOps:

1. **Generate a new GUID** for testing (already done: `1D711FF7-E676-47E2-8B9E-FE311C131F9F`)
2. **Build the task**:
   ```bash
   node make.js build --task AzureResourceManagerTemplateWhatIfV1
   ```
3. **Upload to Azure DevOps**:
   ```bash
   tfx build tasks upload --task-path _build/Tasks/AzureResourceManagerTemplateWhatIfV1
   ```

## Key Features

✨ **Colored Output**: Visual representation of changes
📊 **Pipeline Variables**: Access change counts programmatically
🎯 **All Scopes Supported**: Resource Group, Subscription, Management Group
📝 **Bicep Support**: Works with ARM JSON and Bicep templates
🔒 **Safe**: Preview changes without deploying
⚡ **Async Support**: Handles long-running what-if operations

## Files Modified/Created

- ✅ `Tasks/AzureResourceManagerTemplateWhatIfV1/` (entire directory)
- ✅ `task.json` - Task definition with new metadata
- ✅ `task.loc.json` - Localization file
- ✅ `package.json` - Updated package name
- ✅ `main.ts` - Modified for what-if entry point
- ✅ `models/TaskParameters.ts` - Updated parameters
- ✅ `operations/DeploymentScopeBase.ts` - Added what-if methods
- ✅ `operations/ResourceGroup.ts` - Added whatIf method
- ✅ `operations/Utils.ts` - Fixed deployment mode references
- ✅ `README.md` - New documentation
