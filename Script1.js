// BURGER KINGDOM THEME SYSTEM

const themeButton = document.getElementById("theme-toggle");

function setTheme(theme) {

    document.body.classList.toggle("light-theme", theme === "light");

    if (themeButton) {
        const icon = themeButton.querySelector(".theme-icon");
        const text = themeButton.querySelector(".theme-text");

        if (icon && text) {
            icon.textContent = theme === "light" ? "☾" : "☀";
            text.textContent = theme === "light" ? "Dark Mode" : "Light Mode";
        }
    }

    localStorage.setItem("burgerTheme", theme);
}

// Load saved theme
const savedTheme = localStorage.getItem("burgerTheme") || "dark";
setTheme(savedTheme);

// Toggle theme
if (themeButton) {
    themeButton.addEventListener("click", function () {
        const isLight = document.body.classList.contains("light-theme");
        setTheme(isLight ? "dark" : "light");
    });
}