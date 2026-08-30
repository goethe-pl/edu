/**
 * Minimalny feature-pakiet Goethe.
 * Nie importuj prywatnych plików innych pakietów. Korzystaj z context.store,
 * context.ui albo usług zadeklarowanych w consumes i pobieranych z context.registry.service(uri).
 */
export async function activate(context, descriptor) {
  const api = {
    id: descriptor.id,
    describe() {
      return 'Przykładowa funkcja jest aktywna.';
    },
  };

  // Przykład rozszerzenia CQRS:
  // const unregister = context.store.registerCommand(
  //   'goethe://command/example/run/v1',
  //   (state, payload) => ({ uri: 'goethe://event/example/ran/v1', payload }),
  //   descriptor.id,
  // );

  return api;
}
