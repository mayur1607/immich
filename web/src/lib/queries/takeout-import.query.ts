import { asMutation, queryClient } from '#lib/queries/client.ts';
import { QueryKeys } from '#lib/queries/query-keys.ts';
import {
  cancelTakeoutImport,
  createTakeoutImport,
  deleteTakeoutImport,
  getTakeoutImport,
  getTakeoutImports,
  submitTakeoutImportSession,
  validateTakeoutImport,
} from '@immich/sdk';
import { queryOptions } from '@tanstack/svelte-query';

export const getTakeoutImportsQuery = () =>
  queryOptions({
    queryKey: QueryKeys.takeoutImports(),
    queryFn: ({ signal }) => getTakeoutImports({ signal }),
  });

export const getTakeoutImportQuery = (id: string) =>
  queryOptions({
    queryKey: QueryKeys.takeoutImport({ id }),
    queryFn: ({ signal }) => getTakeoutImport({ params: { id }, signal }),
    enabled: Boolean(id),
  });

export const validateTakeoutImportMutation = () =>
  asMutation(validateTakeoutImport, {
    meta: {
      error: { toast: 'errors.unable_to_validate_takeout_import' },
    },
  });

export const createTakeoutImportMutation = () =>
  asMutation(createTakeoutImport, {
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QueryKeys.takeoutImports() });
    },
    meta: {
      success: { toast: 'takeout_import_created' },
      error: { toast: 'errors.unable_to_create_takeout_import' },
    },
  });

export const submitTakeoutImportSessionMutation = () =>
  asMutation(submitTakeoutImportSession, {
    onSuccess: ({ id }: { id: string }) => {
      queryClient.invalidateQueries({ queryKey: QueryKeys.takeoutImport({ id }) });
    },
    meta: {
      success: { toast: 'takeout_import_session_submitted' },
      error: { toast: 'errors.unable_to_submit_takeout_import_session' },
    },
  });

export const cancelTakeoutImportMutation = () =>
  asMutation(cancelTakeoutImport, {
    onSuccess: ({ id }: { id: string }) => {
      queryClient.invalidateQueries({ queryKey: QueryKeys.takeoutImport({ id }) });
    },
    meta: {
      success: { toast: 'takeout_import_cancelled' },
      error: { toast: 'errors.unable_to_cancel_takeout_import' },
    },
  });

export const deleteTakeoutImportMutation = () =>
  asMutation(deleteTakeoutImport, {
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QueryKeys.takeoutImports() });
    },
    meta: {
      success: { toast: 'takeout_import_deleted' },
      error: { toast: 'errors.unable_to_delete_takeout_import' },
    },
  });
