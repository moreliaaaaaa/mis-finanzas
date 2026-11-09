import { escapeHTML } from "../utils.js";
import loginTemplate from "../../templates/auth-view.html?raw";
import userPanelTemplate from "../../templates/auth-user-panel.html?raw";

const AUTH_ID_MAP = {
  "auth-login-form": "form",
  "auth-name": "nombre",
  "auth-email": "email",
  "auth-country": "country",
  "auth-password": "password",
  "auth-message": "message",
};

export function aplicarPrefijoIdsAuth(container, idPrefix) {
  const idMap = Object.fromEntries(
    Object.entries(AUTH_ID_MAP).map(([originalId, suffix]) => [
      originalId,
      `${idPrefix}-${suffix}`,
    ])
  );

  container.querySelectorAll("[for], [aria-describedby], [aria-labelledby], [aria-controls]")
    .forEach((element) => {
      ["for", "aria-describedby", "aria-labelledby", "aria-controls"].forEach((attribute) => {
        const value = element.getAttribute(attribute);
        if (value) {
          element.setAttribute(
            attribute,
            value.split(/\s+/).map((id) => idMap[id] || id).join(" ")
          );
        }
      });
    });

  Object.entries(idMap).forEach(([originalId, prefixedId]) => {
    const element = container.querySelector(`#${originalId}`);
    if (element) element.id = prefixedId;
  });
}

export function renderizarPlantillaLoginAuth() {
  return loginTemplate;
}

export function renderizarPlantillaUsuarioAuth(user) {
  const safePhoto =
    typeof user?.foto === "string" &&
    /^data:image\/(?:jpeg|jpg|png|webp);base64,/i.test(user.foto)
      ? user.foto
      : "";
  const avatar = safePhoto
    ? `<img src="${safePhoto}" alt="Foto de perfil" class="user-avatar">`
    : `<div class="user-avatar">${escapeHTML((user?.nombre?.charAt(0) || "U").toUpperCase())}</div>`;
  const values = {
    avatar,
    name: escapeHTML(user?.nombre || "Usuario"),
    email: escapeHTML(user?.email || ""),
  };

  return userPanelTemplate.replace(/\{\{(\w+)\}\}/g, (placeholder, key) => {
    if (key === "avatar") return values.avatar;
    return values[key] ?? placeholder;
  });
}
