/**
 * modules/auth.js
 * Sistema de autenticacion con Supabase y respaldo local.
 */

import { getState, setState, estadoFinancieroVacio } from "../state.js";
import { guardarEnStorage, obtenerDelStorage, eliminarDelStorage, definirAlcanceStorage, sinPersistenciaFinanciera } from "../storage.js";
import { mostrarToast } from "../ui.js";
import { getSupabaseClient } from "../supabase.js";

const STORAGE_USERS = "misfinanzas_users";
const STORAGE_SESSION = "misfinanzas_session";
const LOCAL_PASSWORD_ALGORITHM = "pbkdf2-sha256";
const LOCAL_PASSWORD_ITERATIONS = 210000;

let ultimoErrorAuth = null;
let ultimoTipoMensajeAuth = "";

export function reiniciarMensajeAuth() {
  ultimoErrorAuth = null;
  ultimoTipoMensajeAuth = "";
}

export function obtenerMensajeAuth() {
  return { mensaje: ultimoErrorAuth, tipo: ultimoTipoMensajeAuth };
}

const ERRORES_TRADUCIDOS = [
  { regex: /invalid login credentials|invalid_grant|invalid_credentials/i, msg: "Correo o contraseña incorrectos." },
  { regex: /email not confirmed|email_not_confirmed/i, msg: "Debes confirmar tu correo con el enlace que te enviamos antes de iniciar sesión." },
  { regex: /rate limit|too many requests/i, msg: "Demasiados intentos. Espera un momento y vuelve a intentar." },
  { regex: /failed to fetch|network|connection/i, msg: "No se pudo conectar con el servidor. Revisa tu internet e inténtalo de nuevo." },
  { regex: /invalid api key|api key|apikey/i, msg: "La clave publica de Supabase no es valida en esta version de la app. Actualiza la pagina o revisa las variables de Vercel." },
  { regex: /redirect.*url|url.*not.*allowed|not.*allowed/i, msg: "La URL de confirmacion no esta permitida en Supabase. Intenta de nuevo o agrega este dominio en Auth > URL Configuration." },
];

function traducirErrorAuth(error) {
  const mensajeOriginal =
    error?.message || error?.msg || error?.error_description || "Credenciales incorrectas";
  const coincidencia = ERRORES_TRADUCIDOS.find(({ regex }) => regex.test(mensajeOriginal));
  return coincidencia ? coincidencia.msg : mensajeOriginal;
}

function normalizarEmail(email = "") {
  return email
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .trim()
    .toLowerCase();
}

function obtenerRedirectAuth() {
  const { protocol, hostname, origin, pathname } = window.location;
  const esHttp = protocol === "http:" || protocol === "https:";
  const esLocalhost =
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname === "::1" ||
    hostname === "[::1]";

  const esIpPrivada =
    /^10\./.test(hostname) ||
    /^192\.168\./.test(hostname) ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(hostname) ||
    /^169\.254\./.test(hostname);

  if (!esHttp || esIpPrivada) {
    return null;
  }

  if (protocol === "http:" && !esLocalhost) {
    return null;
  }

  return `${origin}${pathname}`;
}

function obtenerOpcionesRedirectAuth() {
  const emailRedirectTo = obtenerRedirectAuth();

  return emailRedirectTo
    ? { emailRedirectTo }
    : {};
}

function esErrorEmailNoConfirmado(error) {
  const mensaje = `${error?.message || ""} ${error?.code || ""} ${error?.name || ""}`;
  return /email not confirmed|email_not_confirmed/i.test(mensaje);
}
export const COUNTRY_OPTIONS = [
  { code: "AR", label: "Argentina", currency: "ARS", language: "es", locale: "es-AR" },
  { code: "BO", label: "Bolivia", currency: "BOB", language: "es", locale: "es-BO" },
  { code: "BR", label: "Brasil", currency: "BRL", language: "pt", locale: "pt-BR" },
  { code: "CL", label: "Chile", currency: "CLP", language: "es", locale: "es-CL" },
  { code: "CO", label: "Colombia", currency: "COP", language: "es", locale: "es-CO" },
  { code: "CR", label: "Costa Rica", currency: "CRC", language: "es", locale: "es-CR" },
  { code: "EC", label: "Ecuador", currency: "USD", language: "es", locale: "es-EC" },
  { code: "SV", label: "El Salvador", currency: "USD", language: "es", locale: "es-SV" },
  { code: "GT", label: "Guatemala", currency: "GTQ", language: "es", locale: "es-GT" },
  { code: "MX", label: "Mexico", currency: "MXN", language: "es", locale: "es-MX" },
  { code: "PA", label: "Panama", currency: "USD", language: "es", locale: "es-PA" },
  { code: "PY", label: "Paraguay", currency: "PYG", language: "es", locale: "es-PY" },
  { code: "PE", label: "Peru", currency: "PEN", language: "es", locale: "es-PE" },
  { code: "DO", label: "Republica Dominicana", currency: "DOP", language: "es", locale: "es-DO" },
  { code: "UY", label: "Uruguay", currency: "UYU", language: "es", locale: "es-UY" },
  { code: "VE", label: "Venezuela", currency: "VES", language: "es", locale: "es-VE" },
];

function getCountryConfig(countryCode = "CL") {
  const normalized = countryCode.trim().toUpperCase();
  return COUNTRY_OPTIONS.find((option) => option.code === normalized) || COUNTRY_OPTIONS[3];
}

function bytesToBase64(bytes) {
  return btoa(String.fromCharCode(...bytes));
}

function base64ToBytes(value) {
  return Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
}

async function sha256Legacy(password) {
  if (!window.crypto?.subtle) return null;

  const data = new TextEncoder().encode(password);
  const hashBuffer = await window.crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function constantTimeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  let diff = a.length ^ b.length;
  const maxLength = Math.max(a.length, b.length);
  for (let index = 0; index < maxLength; index += 1) {
    diff |= (a.charCodeAt(index) || 0) ^ (b.charCodeAt(index) || 0);
  }
  return diff === 0;
}

async function derivarPasswordPBKDF2(password, saltBytes, iterations = LOCAL_PASSWORD_ITERATIONS) {
  if (!window.crypto?.subtle) {
    throw new Error("El modo local requiere Web Crypto disponible en un contexto seguro.");
  }

  const keyMaterial = await window.crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const bits = await window.crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt: saltBytes,
      iterations,
    },
    keyMaterial,
    256
  );

  return bytesToBase64(new Uint8Array(bits));
}

async function obtenerPasswordHash(password) {
  if (!window.crypto?.subtle || !window.crypto?.getRandomValues) {
    throw new Error("No se puede crear una cuenta local segura en este navegador.");
  }

  const salt = new Uint8Array(16);
  window.crypto.getRandomValues(salt);
  const hash = await derivarPasswordPBKDF2(password, salt);
  return `${LOCAL_PASSWORD_ALGORITHM}$${LOCAL_PASSWORD_ITERATIONS}$${bytesToBase64(salt)}$${hash}`;
}

async function verificarPasswordLocal(password, user) {
  const stored = user?.passwordHash;
  if (!stored) return { ok: false, needsUpgrade: false };

  if (stored.startsWith(`${LOCAL_PASSWORD_ALGORITHM}$`)) {
    const [, iterationsRaw, saltRaw, hashRaw] = stored.split("$");
    const iterations = Number.parseInt(iterationsRaw, 10);
    if (!Number.isFinite(iterations) || !saltRaw || !hashRaw) {
      return { ok: false, needsUpgrade: false };
    }

    const hash = await derivarPasswordPBKDF2(password, base64ToBytes(saltRaw), iterations);
    return {
      ok: constantTimeEqual(hash, hashRaw),
      needsUpgrade: iterations < LOCAL_PASSWORD_ITERATIONS,
    };
  }

  const legacyHash = await sha256Legacy(password);
  return {
    ok: constantTimeEqual(legacyHash, stored),
    needsUpgrade: true,
  };
}

function guardarSesionAuth(sessionData = {}) {
  const previousUserId = getState().userId;
  const session = {
    userId: sessionData.userId || null,
    userName: sessionData.userName || null,
    userEmail: sessionData.userEmail || null,
  };

  guardarEnStorage(STORAGE_SESSION, session);
  definirAlcanceStorage(session.userId);

  if (session.userId) {
    const users = obtenerDelStorage(STORAGE_USERS) || {};
    const existente = users[session.userId];
    users[session.userId] = {
      id: session.userId,
      nombre: session.userName || existente?.nombre || "Usuario",
      email: session.userEmail || existente?.email || "",
      foto: existente?.foto || null,
      local: existente?.local ?? false,
      ...(existente?.passwordHash ? { passwordHash: existente.passwordHash } : {}),
      ...(existente?.country ? { country: existente.country } : {}),
      ...(existente?.countryName ? { countryName: existente.countryName } : {}),
      ...(existente?.currency ? { currency: existente.currency } : {}),
      ...(existente?.locale ? { locale: existente.locale } : {}),
      ...(existente?.createdAt ? { createdAt: existente.createdAt } : {}),
    };
    guardarEnStorage(STORAGE_USERS, users);
  }

  setState({
    userId: session.userId,
    userName: session.userName,
    userEmail: session.userEmail,
    ...(previousUserId !== session.userId
      ? { ...estadoFinancieroVacio(), transactions: obtenerDelStorage("transactions") || [] }
      : {}),
  });

  return session;
}

function limpiarSesionAuth() {
  eliminarDelStorage(STORAGE_SESSION);
  sinPersistenciaFinanciera(() => {
    setState({ ...estadoFinancieroVacio(), userId: null, userName: null, userEmail: null });
    definirAlcanceStorage(null);
  });
}

export function inicializarAuth() {
  const session = obtenerDelStorage(STORAGE_SESSION);
  if (session && session.userId) {
    definirAlcanceStorage(session.userId);
    setState({
      userId: session.userId,
      userName: session.userName,
      userEmail: session.userEmail,
    });
    return true;
  }
  return false;
}

export async function registrarUsuario(nombre, email, password, country = "CL") {
  if (!nombre || !email || !password) {
    ultimoErrorAuth = "Completa nombre, correo y contraseña.";
    ultimoTipoMensajeAuth = "error";
    mostrarToast("error", "Complete todos los campos");
    return false;
  }

  if (nombre.trim().length < 2) {
    ultimoErrorAuth = "El nombre debe tener al menos 2 caracteres.";
    ultimoTipoMensajeAuth = "error";
    mostrarToast("error", "El nombre debe tener al menos 2 caracteres");
    return false;
  }

  const emailNormalizado = normalizarEmail(email);

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailNormalizado)) {
    ultimoErrorAuth = "Ingresa un correo electronico valido.";
    ultimoTipoMensajeAuth = "error";
    mostrarToast("error", "Ingresa un correo electronico valido");
    return false;
  }

  if (password.length < 6) {
    ultimoErrorAuth = "La contraseña debe tener al menos 6 caracteres.";
    ultimoTipoMensajeAuth = "error";
    mostrarToast("error", "La contrasena debe tener al menos 6 caracteres");
    return false;
  }

  const supabase = getSupabaseClient();
  if (!supabase) {
    return registrarUsuarioLocal(nombre, email, password, country);
  }

  try {
    const countryConfig = getCountryConfig(country);
    const {
      data: { session },
    } = await supabase.auth.getSession();

    if (session?.user?.is_anonymous) {
      await supabase.auth.signOut();
    }

    const { data, error } = await supabase.auth.signUp({
      email: emailNormalizado,
      password,
      options: {
        ...obtenerOpcionesRedirectAuth(),
        data: {
          nombre: nombre.trim(),
          name: nombre.trim(),
          full_name: nombre.trim(),
          country: countryConfig.code,
          country_name: countryConfig.label,
          currency: countryConfig.currency,
          language: countryConfig.language,
          locale: countryConfig.locale,
        },
      },
    });

    if (error) throw error;

    const user = data?.user;
    if (!user) {
      mostrarToast("error", "No se pudo crear la cuenta");
      return false;
    }

    if (!data?.session && (user.identities?.length ?? 1) === 0) {
      ultimoErrorAuth = "Si este correo ya estaba registrado, inicia sesión o recupera tu contraseña.";
      ultimoTipoMensajeAuth = "error";
      mostrarToast("error", ultimoErrorAuth);
      return false;
    }

    if (!data?.session) {
      ultimoErrorAuth = "Te enviamos un correo de confirmación. Revisa tu bandeja y spam antes de iniciar sesión.";
      ultimoTipoMensajeAuth = "success";
      mostrarToast("success", ultimoErrorAuth);
      return false;
    }

    guardarSesionAuth({
      userId: user.id,
      userName: nombre.trim() || user.email,
      userEmail: user.email || email,
    });

    mostrarToast("success", `Cuenta creada para ${nombre.trim() || email}`);
    return true;
  } catch (error) {
    console.error("Error registrando usuario:", error);
    ultimoErrorAuth = traducirErrorAuth(error);
    ultimoTipoMensajeAuth = "error";
    mostrarToast("error", ultimoErrorAuth);
    return false;
  }
}

async function registrarUsuarioLocal(nombre, email, password, country = "CL") {
  const users = obtenerDelStorage(STORAGE_USERS) || {};
  const emailNormalizado = normalizarEmail(email);
  const emailEnUso = Object.values(users).some((user) => user.email === emailNormalizado);
  const countryConfig = getCountryConfig(country);

  if (emailEnUso) {
    mostrarToast("error", "Este email ya esta registrado");
    return false;
  }

  try {
    const userId =
      window.crypto?.randomUUID?.() ||
      `local_${Date.now()}_${Math.random().toString(16).slice(2)}`;
    const user = {
      id: userId,
      nombre: nombre.trim(),
      email: emailNormalizado,
      country: countryConfig.code,
      countryName: countryConfig.label,
      currency: countryConfig.currency,
      locale: countryConfig.locale,
      passwordHash: await obtenerPasswordHash(password),
      createdAt: new Date().toISOString(),
      local: true,
    };

    users[userId] = user;
    guardarEnStorage(STORAGE_USERS, users);
    guardarSesionAuth({ userId, userName: user.nombre, userEmail: user.email });
    mostrarToast("success", `Cuenta local creada para ${user.nombre || user.email}`);
    return true;
  } catch (error) {
    ultimoErrorAuth = error?.message || "No se pudo crear una cuenta local segura.";
    ultimoTipoMensajeAuth = "error";
    mostrarToast("error", ultimoErrorAuth);
    return false;
  }
}

export async function iniciarSesion(email, password) {
  if (!email || !password) {
    ultimoErrorAuth = "Ingresa tu correo y contraseña.";
    mostrarToast("error", "Ingrese email y contrasena");
    return false;
  }

  const supabase = getSupabaseClient();
  if (supabase) {
    let errorSupabase = null;

    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: normalizarEmail(email),
        password,
      });

      if (!error && data?.user) {
        const user = data.user;
        const nombre =
          user?.user_metadata?.nombre ||
          user?.user_metadata?.name ||
          user?.user_metadata?.full_name ||
          user?.email ||
          "Usuario";

        guardarSesionAuth({ userId: user.id, userName: nombre, userEmail: user.email });
        mostrarToast("success", `Bienvenido/a ${nombre}`);
        return true;
      }

      errorSupabase = error;
    } catch (error) {
      console.error("Error iniciando sesion:", error);
      errorSupabase = error;
    }

    if (esErrorEmailNoConfirmado(errorSupabase)) {
      await reenviarConfirmacion(email);
      return false;
    }

    const mensaje = traducirErrorAuth(errorSupabase);
    ultimoErrorAuth = mensaje;
    mostrarToast("error", mensaje);
    return false;
  }

  return iniciarSesionLocal(email, password);
}

async function reenviarConfirmacion(email) {
  const supabase = getSupabaseClient();
  const emailNormalizado = normalizarEmail(email);

  if (!supabase || !emailNormalizado) {
    ultimoErrorAuth = "Debes confirmar tu correo antes de iniciar sesión.";
    mostrarToast("warning", ultimoErrorAuth);
    return false;
  }

  try {
    const { error } = await supabase.auth.resend({
      type: "signup",
      email: emailNormalizado,
      options: {
        ...obtenerOpcionesRedirectAuth(),
      },
    });

    if (error) throw error;

    ultimoErrorAuth = "Tu correo aún no está confirmado. Te reenviamos el enlace de confirmación.";
    ultimoTipoMensajeAuth = "success";
    mostrarToast("info", ultimoErrorAuth);
    return true;
  } catch (error) {
    ultimoErrorAuth = "Tu correo aún no está confirmado. Revisa el enlace de confirmación o usa recuperar contraseña.";
    ultimoTipoMensajeAuth = "warning";
    console.warn("No se pudo reenviar confirmación:", error);
    mostrarToast("warning", ultimoErrorAuth);
    return false;
  }
}

async function iniciarSesionLocal(email, password) {
  const users = obtenerDelStorage(STORAGE_USERS) || {};
  const emailNormalizado = normalizarEmail(email);
  const user = Object.values(users).find((item) => item.email === emailNormalizado);
  let passwordCheck = { ok: false, needsUpgrade: false };

  if (user) {
    try {
      passwordCheck = await verificarPasswordLocal(password, user);
    } catch (error) {
      console.warn("No se pudo verificar la cuenta local:", error);
    }
  }

  if (!user || !passwordCheck.ok) {
    ultimoErrorAuth = "No encontré esa cuenta local en este dispositivo. El modo local no tiene recuperación por correo.";
    ultimoTipoMensajeAuth = "error";
    mostrarToast("error", ultimoErrorAuth);
    return false;
  }

  if (passwordCheck.needsUpgrade) {
    try {
      user.passwordHash = await obtenerPasswordHash(password);
      users[user.id] = user;
      guardarEnStorage(STORAGE_USERS, users);
    } catch (error) {
      console.warn("No se pudo migrar el hash local:", error);
    }
  }

  guardarSesionAuth({ userId: user.id, userName: user.nombre, userEmail: user.email });
  mostrarToast("success", `Bienvenido/a ${user.nombre || user.email}`);
  return true;
}

export async function recuperarPassword(email) {
  const emailNormalizado = normalizarEmail(email);

  if (!emailNormalizado) {
    mostrarToast("error", "Escribe tu correo electronico para enviarte el enlace");
    return false;
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailNormalizado)) {
    mostrarToast("error", "Ingresa un correo electronico valido");
    return false;
  }

  const supabase = getSupabaseClient();
  if (!supabase) {
    mostrarToast("info", "La recuperacion por correo solo esta disponible con Supabase");
    return false;
  }

  try {
    const redirectTo = `${window.location.origin}${window.location.pathname}?reset-password=true`;
    const { error } = await supabase.auth.resetPasswordForEmail(emailNormalizado, {
      redirectTo,
    });

    if (error) throw error;

    mostrarToast("success", "Te enviamos un correo para recuperar tu contrasena");
    return true;
  } catch (error) {
    console.error("Error recuperando contrasena:", error);
    mostrarToast("error", error?.message || "No se pudo enviar el correo");
    return false;
  }
}

export function cerrarSesion() {
  getSupabaseClient()?.auth?.signOut?.();
  limpiarSesionAuth();
  mostrarToast("info", "Sesion cerrada");
}

export function haySesionActiva() {
  const state = getState();
  return !!state.userId;
}

export function obtenerUsuarioActual() {
  const state = getState();
  if (!state.userId) return null;

  const users = obtenerDelStorage(STORAGE_USERS) || {};
  const user = users[state.userId];
  if (!user) {
    return {
      id: state.userId,
      nombre: state.userName || "Usuario",
      email: state.userEmail || "",
      foto: null,
    };
  }

  return {
    id: user.id,
    nombre: user.nombre,
    email: user.email,
    foto: user.foto || null,
  };
}

export function actualizarPerfil(datos) {
  const state = getState();
  if (!state.userId) return false;

  const users = obtenerDelStorage(STORAGE_USERS) || {};
  const user =
    users[state.userId] || {
      id: state.userId,
      nombre: state.userName || "Usuario",
      email: state.userEmail || "",
      foto: null,
    };

  if (datos.nombre && datos.nombre.trim().length >= 2) {
    user.nombre = datos.nombre.trim();
  }
  if (typeof datos.foto === "string") {
    user.foto = datos.foto;
  }

  users[state.userId] = user;
  guardarEnStorage(STORAGE_USERS, users);

  guardarSesionAuth({
    userId: state.userId,
    userName: user.nombre,
    userEmail: user.email,
  });

  // Sincronizar el nombre con Supabase (si el usuario es de la nube)
  const supabase = getSupabaseClient();
  if (supabase && !user.local) {
    supabase.auth
      .updateUser({
        data: { nombre: user.nombre, name: user.nombre, full_name: user.nombre },
      })
      .catch((error) => console.warn("No se pudo sincronizar el perfil con la nube:", error));
  }

  mostrarToast("success", "Perfil actualizado");
  return true;
}

export default {
  inicializarAuth,
  registrarUsuario,
  iniciarSesion,
  recuperarPassword,
  cerrarSesion,
  haySesionActiva,
  obtenerUsuarioActual,
  actualizarPerfil,
};
