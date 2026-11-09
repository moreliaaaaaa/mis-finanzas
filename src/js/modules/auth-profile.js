import { mostrarToast } from "../ui.js";
import { actualizarPerfil, obtenerUsuarioActual } from "./auth.js";
import { renderizarPanelAuth } from "./auth-panel.js";

let perfilEditInicializado = false;

function redimensionarImagen(archivo, maxSize = 256) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("No se pudo leer la imagen"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("El archivo seleccionado no es una imagen valida"));
      img.onload = () => {
        try {
          const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
          const width = Math.max(1, Math.round(img.width * scale));
          const height = Math.max(1, Math.round(img.height * scale));
          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0, width, height);
          resolve(canvas.toDataURL("image/jpeg", 0.85));
        } catch {
          reject(new Error("No se pudo procesar la imagen"));
        }
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(archivo);
  });
}

export function renderizarPerfil() {
  const vista = document.getElementById("vista-perfil");
  if (!vista) return;

  const user = obtenerUsuarioActual();

  const setAvatar = (containerId, foto, nombre) => {
    const container = document.getElementById(containerId);
    if (!container) return;
    container.innerHTML = "";
    if (foto) {
      const img = document.createElement("img");
      img.src = foto;
      img.alt = "Foto de perfil";
      img.classList.add("profile-avatar-img");
      container.appendChild(img);
    } else {
      container.textContent = (nombre || "U").charAt(0).toUpperCase();
    }
  };

  setAvatar("profile-avatar-badge", user?.foto, user?.nombre);

  const nameEl = document.getElementById("profile-user-name");
  const emailEl = document.getElementById("profile-user-email");
  if (nameEl) nameEl.textContent = user?.nombre || "Mi perfil";
  if (emailEl) emailEl.textContent = user?.email || "Usuario de Morelia Finanzas";

  if (perfilEditInicializado) return;
  perfilEditInicializado = true;

  const editBtn = document.getElementById("profile-edit-info-btn");
  const editPanel = document.getElementById("profile-edit-panel");
  const editForm = document.getElementById("profile-edit-form");
  const nameInput = document.getElementById("profile-edit-name");
  const emailInput = document.getElementById("profile-edit-email");
  const photoInput = document.getElementById("profile-photo-input");
  const photoSelectBtn = document.getElementById("profile-photo-select");
  const photoRemoveBtn = document.getElementById("profile-photo-remove");
  const cancelBtn = document.getElementById("profile-edit-cancel");

  let fotoPendiente = null;

  const abrirEdicion = () => {
    if (!editPanel || !nameInput) return;
    const usuario = obtenerUsuarioActual();
    nameInput.value = usuario?.nombre || "";
    if (emailInput) emailInput.value = usuario?.email || "";
    fotoPendiente = null;
    setAvatar("profile-edit-avatar", usuario?.foto, usuario?.nombre);
    editPanel.hidden = false;
    editPanel.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  editBtn?.addEventListener("click", abrirEdicion);

  cancelBtn?.addEventListener("click", () => {
    if (editPanel) editPanel.hidden = true;
    if (photoInput) photoInput.value = "";
  });

  photoSelectBtn?.addEventListener("click", () => photoInput?.click());

  photoInput?.addEventListener("change", async () => {
    const archivo = photoInput.files?.[0];
    if (!archivo) return;
    if (!archivo.type.startsWith("image/")) {
      mostrarToast("error", "Selecciona un archivo de imagen");
      return;
    }
    try {
      fotoPendiente = await redimensionarImagen(archivo);
      setAvatar("profile-edit-avatar", fotoPendiente, user?.nombre);
    } catch (error) {
      mostrarToast("error", error?.message || "No se pudo procesar la imagen");
    }
  });

  photoRemoveBtn?.addEventListener("click", () => {
    fotoPendiente = "";
    setAvatar("profile-edit-avatar", null, user?.nombre);
    if (photoInput) photoInput.value = "";
  });

  editForm?.addEventListener("submit", (event) => {
    event.preventDefault();
    const nombre = nameInput?.value?.trim() || "";
    if (nombre.length < 2) {
      mostrarToast("error", "El nombre debe tener al menos 2 caracteres");
      return;
    }

    const datos = { nombre };
    if (fotoPendiente !== null) datos.foto = fotoPendiente;

    if (!actualizarPerfil(datos)) return;
    if (editPanel) editPanel.hidden = true;
    if (photoInput) photoInput.value = "";
    renderizarPerfil();
    renderizarPanelAuth("auth-panel");
  });
}
