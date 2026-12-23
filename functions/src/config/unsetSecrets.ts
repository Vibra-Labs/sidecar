// Firebase needs a value for every declared secret. "unset" marks a service you don't use.
export function clearUnsetSecrets(env: NodeJS.ProcessEnv): void {
  for (const name of Object.keys(env)) {
    if (env[name]?.trim() === 'unset') {
      delete env[name];
    }
  }
}

clearUnsetSecrets(process.env);
