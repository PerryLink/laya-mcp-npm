/**
 * Interpreter discovery, separated from the launcher so it can be tested.
 *
 * `bin/laya-mcp.js` runs `main()` the moment it is imported, so anything defined
 * there can only be exercised by actually spawning a Python process. The parts
 * that decide *which* process to spawn are the parts that have been wrong before,
 * and they are pure once the environment is passed in rather than read from the
 * module scope.
 */

/**
 * The environment variable that overrides interpreter discovery outright.
 *
 * Renamed with the rest of the family. `LAYACORE_PYTHON` is still honoured
 * because 0.1.0 and 0.1.1 of this package told users to set it in the error
 * message itself, and silently ignoring a variable a previous version
 * recommended is worse than carrying an alias.
 */
export const ENV_OVERRIDE = 'LAYA_MCP_PYTHON'
export const LEGACY_ENV_OVERRIDE = 'LAYACORE_PYTHON'

export const MIN_PYTHON = [3, 10]

/**
 * The script `bin/laya-mcp.js` runs in a candidate interpreter.
 *
 * It answers both questions in one import: whether `laya_mcp` imports at all
 * (a broken torch build is the common failure) and which Python is doing the
 * importing. The launcher used to accept any interpreter where the import
 * succeeded, so the `MIN_PYTHON` printed in the error message was never checked.
 * A JSON result keeps the two values unambiguous even if a package prints
 * something on stdout during import.
 */
export const PROBE_SCRIPT =
  'import json, sys, laya_mcp; json.dump({"python": list(sys.version_info[:2]), "version": laya_mcp.__version__}, sys.stdout)'

/**
 * Parse the probe script's stdout.
 *
 * Returns null for anything that is not the documented JSON envelope, because a
 * warning printed into stdout should make the candidate unusable rather than be
 * mistaken for a version string.
 */
export const parseProbe = (output) => {
  try {
    const parsed = JSON.parse(String(output).trim())
    const python = parsed?.python
    if (
      !Array.isArray(python)
      || python.length < 2
      || !python.slice(0, 2).every((part) => Number.isInteger(part))
      || typeof parsed.version !== 'string'
      || parsed.version.length === 0
    ) {
      return null
    }
    return { python: python.slice(0, 2), version: parsed.version }
  } catch {
    return null
  }
}

/**
 * Whether a `[major, minor]` pair meets `MIN_PYTHON`.
 *
 * The package itself declares `requires-python >=3.10`, but an interpreter can
 * have it installed with `--no-deps` or from a hand-built checkout. The
 * launcher's own promise is Python 3.10+, so it checks rather than repeating
 * the promise only in the failure text.
 */
export const pythonVersionOk = (version, minimum = MIN_PYTHON) => {
  if (!Array.isArray(version) || version.length < 2) return false
  const [major, minor] = version
  if (!Number.isInteger(major) || !Number.isInteger(minor)) return false
  return major > minimum[0] || (major === minimum[0] && minor >= minimum[1])
}

/**
 * Interpreters to try, in order.
 *
 * The order is not cosmetic. On Windows, `python` frequently resolves to the
 * Microsoft Store execution alias at `%LOCALAPPDATA%\Microsoft\WindowsApps\
 * python.exe`, which is a stub: it prints nothing useful and cannot import
 * anything. It sits *ahead* of a real interpreter on PATH, so a naive "try
 * python, then python3" resolves to the stub, fails the import, and concludes the
 * package is not installed - while the user is looking at a working
 * `pip show laya-mcp`. `py` is the Windows launcher and is a better first guess
 * there; it reports a real interpreter or fails loudly.
 */
export const candidateInterpreters = (platform = process.platform) =>
  platform === 'win32' ? ['py', 'python', 'python3'] : ['python3', 'python']

/**
 * Extra arguments a candidate needs to name a real interpreter.
 *
 * `py -3` is the Windows launcher; without it `py` may pick a stale Python 2.
 */
export const candidateArgs = (candidate) => (candidate === 'py' ? ['-3'] : [])

/**
 * Interpreters a user has explicitly pointed us at, ahead of any guess.
 *
 * `LAYA_MCP_PYTHON` is the escape hatch and wins outright. `VIRTUAL_ENV` is the
 * standard variable an activated virtualenv exports, and honouring it means the
 * common case - a user who activated the environment they installed into - works
 * without configuration, which PATH alone cannot deliver because the activation
 * is not visible to a process spawned by a harness.
 */
export const explicitInterpreters = (env = process.env, platform = process.platform) => {
  const found = []
  const override = env[ENV_OVERRIDE] || env[LEGACY_ENV_OVERRIDE]
  if (override) found.push({ interpreter: override, args: [], source: ENV_OVERRIDE })
  if (env.VIRTUAL_ENV) {
    found.push({
      interpreter: `${env.VIRTUAL_ENV.replace(/[\\/]+$/, '')}${
        platform === 'win32' ? '\\Scripts\\python.exe' : '/bin/python'
      }`,
      args: [],
      source: 'VIRTUAL_ENV',
    })
  }
  return found
}
