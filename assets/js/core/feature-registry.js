function assertArray(value, label) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
    throw new Error(`${label} musi być tablicą tekstowych identyfikatorów.`);
  }
  return value;
}

function validateManifest(manifest, url) {
  for (const key of ['id', 'uri', 'version', 'entry']) {
    if (!manifest?.[key] || typeof manifest[key] !== 'string') {
      throw new Error(`Manifest ${url} nie zawiera poprawnego pola ${key}.`);
    }
  }
  return {
    ...manifest,
    dependsOn: assertArray(manifest.dependsOn, `${manifest.id}.dependsOn`),
    provides: assertArray(manifest.provides, `${manifest.id}.provides`),
    consumes: assertArray(manifest.consumes, `${manifest.id}.consumes`),
    commands: assertArray(manifest.commands, `${manifest.id}.commands`),
    events: assertArray(manifest.events, `${manifest.id}.events`),
  };
}

export class FeatureRegistry {
  constructor(context, uriRegistry = context.uriRegistry) {
    this.context = context;
    this.uriRegistry = uriRegistry;
    this.features = new Map();
    this.services = new Map();
  }

  async readPackageDescriptor(descriptor, manifestUrl) {
    const packageUrl = new URL(
      descriptor.manifest || `../features/${descriptor.id}/feature.json`,
      new URL(manifestUrl, location.href),
    );
    const response = await fetch(packageUrl, { cache: 'no-store' });
    if (!response.ok) throw new Error(`Nie można załadować pakietu ${descriptor.id} (${response.status}).`);
    const packageManifest = validateManifest(await response.json(), packageUrl.href);
    if (packageManifest.id !== descriptor.id) {
      throw new Error(`Pakiet ${descriptor.id} wskazuje manifest o id ${packageManifest.id}.`);
    }
    if (descriptor.uri && descriptor.uri !== packageManifest.uri) {
      throw new Error(`Niezgodny URI pakietu ${descriptor.id}.`);
    }
    return {
      ...packageManifest,
      enabled: descriptor.enabled ?? packageManifest.enabledByDefault ?? true,
      manifestUrl: packageUrl,
      capabilities: descriptor.capabilities || packageManifest.capabilities || [],
    };
  }

  async load(manifestUrl = './config/features.json') {
    const response = await fetch(manifestUrl, { cache: 'no-store' });
    if (!response.ok) throw new Error(`Nie można załadować manifestu funkcji (${response.status}).`);
    const root = await response.json();
    const rawPackages = root.packages || [];
    const packages = [];
    for (const descriptor of rawPackages) packages.push(await this.readPackageDescriptor(descriptor, manifestUrl));

    const enabled = packages.filter((item) => item.enabled);
    const byId = new Map(enabled.map((item) => [item.id, item]));
    const providers = new Map();
    for (const descriptor of enabled) {
      this.uriRegistry?.register(descriptor.uri, { owner: descriptor.id });
      for (const uri of descriptor.provides) this.uriRegistry?.register(uri, { owner: descriptor.id });
      for (const uri of [...descriptor.commands, ...descriptor.events]) {
        if (!this.uriRegistry?.has(uri)) this.uriRegistry?.register(uri, { owner: 'extension-contract' });
      }
      for (const service of descriptor.provides) {
        if (providers.has(service)) throw new Error(`Usługa ${service} ma dwóch dostawców.`);
        providers.set(service, descriptor.id);
      }
    }

    for (const descriptor of enabled) {
      for (const dependency of descriptor.dependsOn) {
        if (!byId.has(dependency)) throw new Error(`Pakiet ${descriptor.id} wymaga wyłączonego/brakującego pakietu ${dependency}.`);
      }
      for (const service of descriptor.consumes) {
        if (!providers.has(service)) throw new Error(`Pakiet ${descriptor.id} wymaga brakującej usługi ${service}.`);
      }
    }

    const loaded = new Set();
    for (let pass = 0; pass < enabled.length + 1; pass += 1) {
      let changed = false;
      for (const descriptor of enabled) {
        if (loaded.has(descriptor.id) || !descriptor.dependsOn.every((id) => loaded.has(id))) continue;
        const entryUrl = new URL(descriptor.entry, descriptor.manifestUrl);
        const module = await import(entryUrl.href);
        if (typeof module.activate !== 'function') throw new Error(`Pakiet ${descriptor.id} nie eksportuje activate(context).`);
        const instance = await module.activate(this.context, descriptor);
        this.features.set(descriptor.id, { descriptor, module, instance });
        for (const service of descriptor.provides) this.services.set(service, instance);
        loaded.add(descriptor.id);
        changed = true;
      }
      if (!changed) break;
    }

    const unresolved = enabled.filter((item) => !loaded.has(item.id));
    if (unresolved.length) {
      throw new Error(`Nierozwiązane lub cykliczne zależności pakietów: ${unresolved.map((item) => item.id).join(', ')}`);
    }
    return this;
  }

  get(id) {
    return this.features.get(id)?.instance;
  }

  service(uri) {
    if (!this.services.has(uri)) throw new Error(`Usługa ${uri} nie została uruchomiona.`);
    return this.services.get(uri);
  }

  has(id) {
    return this.features.has(id);
  }
}
