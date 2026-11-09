import { getState } from "../state.js";
import { initializarIconos, mostrarToast } from "../ui.js";
import { getSupabaseClient } from "../supabase.js";
import { recalcularYRenderizar } from "./dashboard.js";
import {
  cerrarSesion,
  obtenerMensajeAuth,
  obtenerUsuarioActual,
  recuperarPassword,
  registrarUsuario,
  reiniciarMensajeAuth,
  iniciarSesion,
  COUNTRY_OPTIONS,
} from "./auth.js";
import {
  aplicarPrefijoIdsAuth,
  renderizarPlantillaLoginAuth,
  renderizarPlantillaUsuarioAuth,
} from "./auth-templates.js";

export async function renderizarPanelAuth(containerId = "auth-panel") {
  const container = document.getElementById(containerId);
  if (!container) return;

  const state = getState();
  const idPrefix = `auth-${containerId.replace(/[^a-z0-9_-]/gi, "-")}`;

  if (state.userId) {
    const user = obtenerUsuarioActual();
    container.innerHTML = renderizarPlantillaUsuarioAuth(user);

    container.querySelector("[data-auth-action='logout']")?.addEventListener("click", async () => {
      cerrarSesion();
      recalcularYRenderizar();
      await renderizarPanelAuth(containerId);
      if (containerId !== "auth-panel") {
        await renderizarPanelAuth("auth-panel");
      }
      window.mostrarLoginScreen?.();
    });
    return;
  }

  container.innerHTML = renderizarPlantillaLoginAuth();
  aplicarPrefijoIdsAuth(container, idPrefix);

  const countrySelect = container.querySelector(`#${idPrefix}-country`);
  if (countrySelect) {
    countrySelect.innerHTML = COUNTRY_OPTIONS.map(
      (option) => `<option value="${option.code}" ${option.code === "CL" ? "selected" : ""}>${option.label}</option>`
    ).join("");
  }

  const loginBtn = container.querySelector("[data-auth-action='login']");
  const signupBtn = container.querySelector("[data-auth-action='signup']");
  const recoverBtn = container.querySelector("[data-auth-action='recover']");
  const togglePasswordBtn = container.querySelector("[data-auth-action='toggle-password']");
  const message = container.querySelector(".auth-message");
  const authPanel = container.querySelector(".auth-panel");
  const authCopy = container.querySelector(".auth-copy--brand");
  const nameInput = container.querySelector(`#${idPrefix}-nombre`);
  const emailInput = container.querySelector(`#${idPrefix}-email`);
  const countryInput = container.querySelector(`#${idPrefix}-country`);
  const passwordInput = container.querySelector(`#${idPrefix}-password`);
  let authMode = "login";
  const isLocalAuthMode = !getSupabaseClient();

  const setLoading = (isLoading) => {
    [loginBtn, signupBtn, recoverBtn].forEach((button) => {
      if (!button) return;
      button.disabled = isLoading;
      button.toggleAttribute("data-loading", isLoading);
    });
  };

  const setMessage = (text, type = "") => {
    if (!message) return;
    message.textContent = text;
    message.classList.toggle("is-error", type === "error");
    message.classList.toggle("is-success", type === "success");
  };

  const setAuthMode = (mode) => {
    const isSignup = mode === "signup";
    authMode = isSignup ? "signup" : "login";

    authPanel?.classList.toggle("is-signup", isSignup);
    authPanel?.setAttribute("data-auth-mode", authMode);

    nameInput?.toggleAttribute("required", isSignup);
    countryInput?.toggleAttribute("required", isSignup);

    if (nameInput) nameInput.disabled = !isSignup;
    if (countryInput) countryInput.disabled = !isSignup;
    if (passwordInput) {
      passwordInput.autocomplete = isSignup ? "new-password" : "current-password";
    }
    if (authCopy) {
      authCopy.textContent = isLocalAuthMode
        ? isSignup
          ? "Cuenta local en este dispositivo. Sin recuperación por correo."
          : "Modo local en este dispositivo. Sin recuperación por correo."
        : isSignup
          ? "Crea tu cuenta."
          : "Inicia sesión.";
    }
    if (signupBtn) signupBtn.textContent = isSignup ? "Crear cuenta" : "Registrarse";
    if (loginBtn) {
      loginBtn.textContent = isSignup ? "Ya tengo cuenta" : "Iniciar sesión";
      loginBtn.type = isSignup ? "button" : "submit";
    }

    setMessage("");
  };

  const runAuthAction = async (action) => {
    const email = emailInput?.value || "";
    const password = passwordInput?.value || "";
    const nombre = nameInput?.value || "";
    const country = countryInput?.value || "CL";

    reiniciarMensajeAuth();
    setLoading(true);
    setMessage(
      action === "signup"
        ? "Creando cuenta..."
        : action === "recover"
          ? "Enviando correo de recuperacion..."
          : "Iniciando sesion..."
    );

    try {
      const ok =
        action === "signup"
          ? await registrarUsuario(nombre, email, password, country)
          : action === "recover"
            ? await recuperarPassword(email)
            : await iniciarSesion(email, password);

      if (ok && action !== "recover") {
        window.location.reload();
      } else if (ok) {
        setMessage("Te enviamos un correo para recuperar tu contrasena.", "success");
      } else {
        const authMessage = obtenerMensajeAuth();
        setMessage(
          authMessage.mensaje || "Revisa los datos e intentalo nuevamente.",
          authMessage.tipo || "error"
        );
      }
    } finally {
      setLoading(false);
    }
  };

  setAuthMode("login");

  togglePasswordBtn?.addEventListener("click", () => {
    if (!passwordInput || !togglePasswordBtn) return;
    const isVisible = passwordInput.type === "text";
    passwordInput.type = isVisible ? "password" : "text";
    togglePasswordBtn.setAttribute("aria-pressed", String(!isVisible));
    togglePasswordBtn.setAttribute(
      "aria-label",
      isVisible ? "Mostrar contrasena" : "Ocultar contrasena"
    );

    const iconoLucide = togglePasswordBtn.querySelector("[data-lucide]");
    if (iconoLucide) {
      iconoLucide.setAttribute("data-lucide", isVisible ? "eye" : "eye-off");
      initializarIconos();
    }
  });

  container.querySelector(`#${idPrefix}-form`)?.addEventListener("submit", (event) => {
    event.preventDefault();
    runAuthAction(authMode === "signup" ? "signup" : "login");
  });

  loginBtn?.addEventListener("click", (event) => {
    if (authMode !== "signup") return;
    event.preventDefault();
    setAuthMode("login");
    emailInput?.focus();
  });

  signupBtn?.addEventListener("click", () => {
    if (authMode !== "signup") {
      setAuthMode("signup");
      nameInput?.focus();
      return;
    }

    runAuthAction("signup");
  });
  recoverBtn?.addEventListener("click", () => runAuthAction("recover"));

  initializarIconos();
}
