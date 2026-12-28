<script lang="ts">
  import { onMount } from 'svelte';
  import { Button } from '@immich/ui';
  import { t } from 'svelte-i18n';
  import { Route } from '#lib/route.ts';
  import {
    getTakeoutImportsQuery,
    validateTakeoutImportMutation,
    createTakeoutImportMutation,
    submitTakeoutImportSessionMutation,
    cancelTakeoutImportMutation,
    deleteTakeoutImportMutation,
    getTakeoutImportQuery,
  } from '#lib/queries/takeout-import.query.ts';
  import { createPreloadedQuery, useMutation } from '#lib/queries/client.ts';
  import type { PageData } from './$types';

  interface TakeoutImportPart {
    index: number;
    filename: string;
    expectedBytes: number;
    bytesDone: number;
    state: string;
    attempts: number;
    lastError: string | null;
  }

  interface TakeoutImportStats {
    uploaded: number;
    duplicates: number;
    albumsCreated: number;
    unmatched: number;
    errors: number;
  }

  interface TakeoutImport {
    id: string;
    status: string;
    partsTotal: number;
    parts: TakeoutImportPart[];
    estimatedTotalBytes: number | null;
    stats: TakeoutImportStats | null;
    errorCode: string | null;
    errorMessage: string | null;
    stagingPath: string;
    createdAt: string;
    startedAt: string | null;
    finishedAt: string | null;
    updatedAt: string;
  }

  type Step = 'instructions' | 'paste' | 'options' | 'run' | 'report';

  let { data }: Props = $props();
  interface Props {
    data: PageData;
  }

  const query = createPreloadedQuery(getTakeoutImportsQuery);
  const imports = $derived(query.data ?? []);

  const validateMutation = useMutation(validateTakeoutImportMutation());
  const createMutation = useMutation(createTakeoutImportMutation());
  const sessionMutation = useMutation(submitTakeoutImportSessionMutation());
  const cancelMutation = useMutation(cancelTakeoutImportMutation());
  const deleteMutation = useMutation(deleteTakeoutImportMutation());

  let activeImport: TakeoutImport | null = $state(null);
  let step: Step = 'instructions';
  let curlText = $state('');
  let partsTotal = $state(1);
  let validationError = $state<string | null>(null);
  let validating = $state(false);

  // Options
  let createAlbums = $state(true);
  let skipDuplicates = $state(true);
  let stackBurst = $state(true);
  let stackRawJpeg = $state(true);
  let importArchived = $state(true);
  let importPartner = $state(false);
  let keepStaging = $state(false);
  let dryRun = $state(false);

  const activeImportId = $derived(activeImport?.id);
  const canCreate = $derived(imports.length === 0 || !imports.some((i) => ['downloading', 'waiting_for_session', 'importing'].includes(i.status)));

  const statusLabel = (status: string) => {
    const labels: Record<string, string> = {
      validating: $t('takeout_import_status_validating'),
      queued: $t('takeout_import_status_queued'),
      downloading: $t('takeout_import_status_downloading'),
      waiting_for_session: $t('takeout_import_status_waiting_for_session'),
      importing: $t('takeout_import_status_importing'),
      completed: $t('takeout_import_status_completed'),
      failed: $t('takeout_import_status_failed'),
      cancelled: $t('takeout_import_status_cancelled'),
      interrupted: $t('takeout_import_status_interrupted'),
    };
    return labels[status] ?? status;
  };

  const onValidate = async () => {
    validationError = null;
    validating = true;
    try {
      await validateMutation.mutateAsync({ curl: curlText, partsTotal });
      step = 'options';
    } catch {
      // error toast shown by mutation cache
      validationError = 'Validation failed. Check the cURL text and try again.';
    } finally {
      validating = false;
    }
  };

  const onCreate = async () => {
    try {
      const result = await createMutation.mutateAsync({
        partsTotal,
        options: {
          createAlbums,
          skipDuplicates,
          stackBurst,
          stackRawJpeg,
          importArchived,
          importPartner,
          keepStaging,
          dryRun,
        },
      });
      activeImport = result as unknown as TakeoutImport;
      step = 'run';
      curlText = '';
    } catch {
      // error toast shown by mutation cache
    }
  };

  const onSubmitSession = async () => {
    if (!activeImportId) return;
    try {
      await sessionMutation.mutateAsync({ id: activeImportId, curl: curlText });
      step = 'run';
      curlText = '';
    } catch {
      // error toast shown by mutation cache
    }
  };

  const onCancel = async () => {
    if (!activeImportId) return;
    try {
      await cancelMutation.mutateAsync({ id: activeImportId });
      activeImport = null;
      step = 'instructions';
    } catch {
      // error toast shown by mutation cache
    }
  };

  const onDelete = async () => {
    if (!activeImportId) return;
    try {
      await deleteMutation.mutateAsync({ id: activeImportId });
      activeImport = null;
      step = 'instructions';
    } catch {
      // error toast shown by mutation cache
    }
  };

  const restartImport = () => {
    step = 'paste';
    activeImport = null;
  };

  const bytesDone = $derived(
    activeImport?.parts?.reduce((sum, p) => sum + p.bytesDone, 0) ?? 0,
  );
  const totalBytes = $derived(activeImport?.estimatedTotalBytes ?? 0);
  const progressPercent = $derived(
    totalBytes > 0 ? Math.min(100, Math.round((bytesDone / totalBytes) * 100)) : 0,
  );
</script>

<UserPageLayout title={$t('takeout_import_title')}>
  <div class="m-auto w-full max-w-3xl">
    {#if step === 'instructions'}
      <div class="mt-5">
        <h1 class="text-2xl font-semibold mb-4">{$t('takeout_import_title')}</h1>
        <div class="bg-gray-50 border border-gray-200 rounded-lg p-6 mb-6">
          <h2 class="text-lg font-medium mb-2">{$t('takeout_import_step_setup')}</h2>
          <p class="text-sm text-gray-600 mb-4">{$t('takeout_import_setup_instructions')}</p>
          <ol class="list-decimal list-inside text-sm text-gray-700 space-y-2">
            <li>Open Google Takeout, select Google Photos only, export type "Once", file type .zip, size 50 GB.</li>
            <li>Wait for Google's email, then open the download page.</li>
            <li>Open browser developer tools, Network tab, start the download of part 1.</li>
            <li>Right-click the final download request and choose "Copy as cURL".</li>
            <li>Pause (do not cancel) the browser download.</li>
          </ol>
          <p class="mt-4 text-sm text-red-600 font-medium">
            { $t('takeout_import_warning_session') }
          </p>
        </div>
        <Button onClick={() => (step = 'paste')}>{$t('takeout_import_run')}</Button>
      </div>
    {:else if step === 'paste'}
      <div class="mt-5">
        <h1 class="text-2xl font-semibold mb-4">{$t('takeout_import_paste_and_validate')}</h1>
        <textarea
          bind:value={curlText}
          rows={8}
          class="w-full mb-4 font-mono text-sm border rounded p-3"
          placeholder="Paste the cURL text copied from your browser download request..."
        />
        <div class="flex gap-2">
          <input
            bind:value={partsTotal}
            type="number"
            min="1"
            max="1000"
            placeholder="Total parts"
            class="w-48 border rounded p-2"
          />
          <Button disabled={validating} onClick={onValidate}>
            {validating ? $t('validating') : $t('validate')}
          </Button>
        </div>
        {validationError && <p class="mt-3 text-red-600 text-sm">{validationError}</p>}
        <Button outline onClick={() => (step = 'instructions')}>{$t('back')}</Button>
      </div>
    {:else if step === 'options'}
      <div class="mt-5">
        <h1 class="text-2xl font-semibold mb-4">{$t('takeout_import_options')}</h1>
        <div class="space-y-4">
          <label class="flex items-center gap-3 cursor-pointer">
            <input type="checkbox" bind:checked={createAlbums} class="form-checkbox" />
            <span>{$t('takeout_import_create_albums')}</span>
          </label>
          <label class="flex items-center gap-3 cursor-pointer">
            <input type="checkbox" bind:checked={skipDuplicates} class="form-checkbox" />
            <span>{$t('takeout_import_skip_duplicates')}</span>
          </label>
          <label class="flex items-center gap-3 cursor-pointer">
            <input type="checkbox" bind:checked={stackBurst} class="form-checkbox" />
            <span>{$t('takeout_import_stack_burst')}</span>
          </label>
          <label class="flex items-center gap-3 cursor-pointer">
            <input type="checkbox" bind:checked={stackRawJpeg} class="form-checkbox" />
            <span>{$t('takeout_import_stack_raw_jpeg')}</span>
          </label>
          <label class="flex items-center gap-3 cursor-pointer">
            <input type="checkbox" bind:checked={importArchived} class="form-checkbox" />
            <span>{$t('takeout_import_import_archived')}</span>
          </label>
          <label class="flex items-center gap-3 cursor-pointer">
            <input type="checkbox" bind:checked={importPartner} class="form-checkbox" />
            <span>{$t('takeout_import_import_partner')}</span>
          </label>
          <label class="flex items-center gap-3 cursor-pointer">
            <input type="checkbox" bind:checked={keepStaging} class="form-checkbox" />
            <span>{$t('takeout_import_keep_staging')}</span>
          </label>
          <label class="flex items-center gap-3 cursor-pointer">
            <input type="checkbox" bind:checked={dryRun} class="form-checkbox" />
            <span>{$t('takeout_import_dry_run')}</span>
          </label>
        </div>
        <div class="mt-6 flex gap-2 justify-end">
          <Button outline onClick={() => (step = 'paste')}>{$t('back')}</Button>
          <Button disabled={!canCreate} onClick={onCreate}>{$t('takeout_import_run')}</Button>
        </div>
      </div>
    {:else if step === 'run'}
      <div class="mt-5">
        <h1 class="text-2xl font-semibold mb-4">{$t('takeout_import_progress')}</h1>
        {#if activeImport}
          <div class="mb-4">
            <div class="flex justify-between text-sm mb-1">
              <span>{statusLabel(activeImport.status)}</span>
              <span>{progressPercent}%</span>
            </div>
            <div class="w-full bg-gray-200 rounded-full h-2">
              <div class="bg-blue-600 h-2 rounded-full" style="width: {progressPercent}%" />
            </div>
          </div>
          <table class="w-full text-sm mb-6">
            <thead>
              <tr class="border-b text-left text-gray-500">
                <th class="pb-2">Part</th><th class="pb-2">State</th><th class="pb-2 text-right">Bytes</th>
              </tr>
            </thead>
            <tbody>
              {#each activeImport.parts as part (part.index)}
                <tr class="border-b">
                  <td class="py-1">Part {part.index + 1}</td>
                  <td class="py-1">{part.state}</td>
                  <td class="py-1 text-right">{part.bytesDone.toLocaleString()}</td>
                </tr>
              {/each}
            </tbody>
          </table>
          {#if activeImport.status === 'waiting_for_session'}
            <div class="bg-amber-50 border border-amber-200 rounded-lg p-4 mb-4">
              <p class="text-amber-800 text-sm">{$t('takeout_import_error_session_expired', { values: { index: activeImport.parts.findIndex((p) => p.state === 'pending') + 1 } })}</p>
              <textarea bind:value={curlText} rows={3} class="w-full mt-2 font-mono text-sm border rounded p-2" placeholder="Paste a fresh cURL to resume..." />
              <Button onClick={onSubmitSession}>{$t('takeout_import_paste_fresh_session')}</Button>
            </div>
          {:else if activeImport.status === 'failed'}
            <div class="bg-red-50 border border-red-200 rounded-lg p-4 mb-4">
              <p class="text-red-800 text-sm">{activeImport.errorMessage ?? $t('takeout_import_error_import_failed')}</p>
            </div>
          {/if}
          <div class="flex gap-2">
            {#if activeImport.status === 'downloading' || activeImport.status === 'importing'}
              <Button onClick={onCancel}>{$t('takeout_import_cancel')}</Button>
            {:else}
              <Button onClick={restartImport}>{$t('takeout_import_paste_fresh_session')}</Button>
            {/if}
          </div>
        {/if}
      </div>
    {:else if step === 'report'}
      <div class="mt-5">
        <h1 class="text-2xl font-semibold mb-4">{$t('takeout_import_report')}</h1>
        {#if activeImport}
          <div class="grid grid-cols-2 gap-4 mb-6">
            <div class="bg-gray-50 p-4 rounded-lg">
              <div class="text-sm text-gray-500">{$t('takeout_import_uploaded')}</div>
              <div class="text-2xl font-semibold">{activeImport.stats?.uploaded ?? 0}</div>
            </div>
            <div class="bg-gray-50 p-4 rounded-lg">
              <div class="text-sm text-gray-500">{$t('takeout_import_duplicates_skipped')}</div>
              <div class="text-2xl font-semibold">{activeImport.stats?.duplicates ?? 0}</div>
            </div>
            <div class="bg-gray-50 p-4 rounded-lg">
              <div class="text-sm text-gray-500">{$t('takeout_import_albums_created')}</div>
              <div class="text-2xl font-semibold">{activeImport.stats?.albumsCreated ?? 0}</div>
            </div>
            <div class="bg-gray-50 p-4 rounded-lg">
              <div class="text-sm text-gray-500">{$t('takeout_import_errors')}</div>
              <div class="text-2xl font-semibold text-red-600">{activeImport.stats?.errors ?? 0}</div>
            </div>
          </div>
          <Button outline onClick={() => { activeImport = null; step = 'instructions'; }}>{$t('takeout_import_delete_import')}</Button>
        {/if}
      </div>
    {/if}
  </div>
</UserPageLayout>
