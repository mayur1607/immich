<script lang="ts">
  import SettingInputField from '#lib/components/shared-components/settings/SettingInputField.svelte';
  import SettingToggleField from '#lib/components/shared-components/settings/SettingToggleField.svelte';
  import SystemConfigButtonRow from '#lib/components/shared-components/settings/SystemConfigButtonRow.svelte';
  import { SettingInputFieldType } from '#lib/constants.ts';
  import { createPreloadedQuery } from '#lib/queries/client.ts';
  import { getAdminConfigQuery } from '#lib/queries/config-admin.query.ts';
  import { t } from 'svelte-i18n';

  const query = createPreloadedQuery(getAdminConfigQuery);
  const config = $derived(query.data);

  let configToEdit = $state(
    config ? ({ ...config } as typeof config) : ({} as typeof config),
  );

  const isEnabled = $derived(configToEdit.takeoutImport?.enabled ?? false);
</script>

<div>
  <div>
    <SettingToggleField
      label={$t('admin.takeout_import_enabled')}
      description={$t('admin.takeout_import_enabled_description')}
      key="takeoutImport.enabled"
      bind:checked={configToEdit.takeoutImport.enabled}
    />

    {#if isEnabled}
      <SettingInputField
        inputType={SettingInputFieldType.NUMBER}
        label={$t('admin.takeout_import_max_parts')}
        description={$t('admin.takeout_import_max_parts_description')}
        key="takeoutImport.maxParts"
        bind:value={configToEdit.takeoutImport.maxParts}
        required={true}
        min={1}
        max={1000}
        isEdited={configToEdit.takeoutImport.maxParts !== config.takeoutImport?.maxParts}
      />

      <SettingInputField
        inputType={SettingInputFieldType.NUMBER}
        label={$t('admin.takeout_import_bandwidth_limit')}
        description={$t('admin.takeout_import_bandwidth_limit_description')}
        key="takeoutImport.bandwidthLimitMbps"
        bind:value={configToEdit.takeoutImport.bandwidthLimitMbps}
        min={0}
        isEdited={
          configToEdit.takeoutImport.bandwidthLimitMbps !== config.takeoutImport?.bandwidthLimitMbps
        }
      />
    {/if}

    <div class="ms-4">
      <SystemConfigButtonRow bind:configToEdit keys={['takeoutImport']} />
    </div>
  </div>
</div>
