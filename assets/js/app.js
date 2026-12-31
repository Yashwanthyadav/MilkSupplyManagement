
// DISPLAY CURRENT DATE

const dateElement = document.getElementById("currentDate");

const today = new Date();

dateElement.textContent = today.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric"
});


// QUICK ACTION BUTTONS

const actionButtons = document.querySelectorAll(".action-btn");

actionButtons.forEach(button => {

    button.addEventListener("click", () => {

        const action = button.dataset.action;

        if (!action) {
            return;
        }

        if (action === "bill") {
            document.getElementById("billingNavLink").click();
            return;
        }

        if (action === "payment") {
            document.getElementById("paymentsNavLink").click();
            return;
        }

        const messages = {
            customer: "Customer management module will be developed next.",
            delivery: "Daily delivery module will be developed next."
        };

        alert(messages[action]);

    });

});


// NOTIFICATION BUTTON

const notificationButton = document.querySelector(".notification-btn");

notificationButton.addEventListener("click", () => {
    alert("Your notification centre will be developed in a later module.");
});


// INITIAL APPLICATION MESSAGE

console.log("MilkFlow application loaded successfully!");
