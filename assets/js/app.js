
import { getBusinessDate } from './features/deliveries/data.js';

const dateElement = document.getElementById("currentDate");
const [year, month, day] = getBusinessDate().split('-').map(Number);
dateElement.textContent = new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC"
}).format(new Date(Date.UTC(year, month - 1, day)));

const ownerDeliveriesPage = "./owner-deliveries.html";
const deliveryViewAllButton = document.getElementById(
    "viewAllDeliveriesButton"
);
deliveryViewAllButton.addEventListener("click", () => {
    window.location.assign(ownerDeliveriesPage);
});

const dashboardSectionLinks = {
    "#dashboard": "dashboardNavLink",
    "#customers": "customersNavLink",
    "#products": "productsNavLink",
    "#billing": "billingNavLink",
    "#payments": "paymentsNavLink"
};
window.addEventListener("DOMContentLoaded", () => {
    const navLinkId = dashboardSectionLinks[window.location.hash];
    if (navLinkId) {
        document.getElementById(navLinkId).click();
        document.documentElement.removeAttribute("data-initial-section");
    }
});

const actionButtons = document.querySelectorAll(".action-btn");
actionButtons.forEach(button => {
    button.addEventListener("click", () => {
        const action = button.dataset.action;
        if (action === "bill") {
            document.getElementById("billingNavLink").click();
        } else if (action === "payment") {
            document.getElementById("paymentsNavLink").click();
        } else if (action === "delivery") {
            window.location.assign(ownerDeliveriesPage);
        }
    });
});

// NOTIFICATION BUTTON
const notificationButton = document.querySelector(".notification-btn");
notificationButton.addEventListener("click", () => {
    alert("Your notification centre will be developed in a later module.");
});

console.log("MilkFlow application loaded successfully!");
