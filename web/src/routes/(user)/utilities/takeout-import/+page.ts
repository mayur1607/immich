import { queryClient } from '#lib/queries/client.ts';
import { getTakeoutImportsQuery } from '#lib/queries/takeout-import.query.ts';
import { authenticate } from '#lib/utils/auth.ts';
import { getFormatter } from '#lib/utils/i18n.ts';
import type { PageLoad } from './$types';

export const load = (async ({ url }) => {
  await authenticate(url);
  await queryClient.query(getTakeoutImportsQuery());
  const $t = await getFormatter();

  return {
    meta: {
      title: $t('takeout_import_title'),
    },
  };
}) satisfies PageLoad;
