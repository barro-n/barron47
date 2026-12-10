
# Import necessary modules
import numpy as np
import pandas as pd
import matplotlib.pyplot as plt
import seaborn as sns

from sklearn.datasets import make_moons
from sklearn.model_selection import train_test_split
from sklearn.svm import SVC
from sklearn.metrics import accuracy_score, confusion_matrix

# Generate the Moons dataset
X, y = make_moons(n_samples=1000, noise=0.2, random_state=42)

# Convert the data into DataFrames
X = pd.DataFrame(X, columns=["Feature1", "Feature2"])
y = pd.DataFrame(y, columns=["class"])

# Split the data (80% training, 20% testing)
X_train, X_test, y_train, y_test = train_test_split(
    X, y, test_size=0.2, random_state=42
)

# Initialize SVM model with linear kernel and C=1.0
model_linear = SVC(kernel="linear", C=1.0)

# Fit the SVM model
model_linear.fit(X_train, np.ravel(y_train))

# Predict the classes for the test set
y_pred = model_linear.predict(X_test)

# Calculate accuracy and confusion matrix
accuracy = accuracy_score(y_test, y_pred)
conf_matrix = confusion_matrix(y_test, y_pred)

print(f"Accuracy for linear SVM: {accuracy:.2f}")
print(conf_matrix)

# Plot the confusion matrix
plt.figure(figsize=(8, 6))
sns.heatmap(conf_matrix, annot=True, fmt="d")
plt.title("Confusion Matrix")
plt.xlabel("Predicted")
plt.ylabel("Actual")
plt.show()

# How many false positives were detected?
print(f"Number of false positives detected: {conf_matrix[0][1]}")

# Initialize and fit SVM models with different kernels
kernels = ["linear", "poly", "rbf"]

for kernel in kernels:
    # Create SVM model
    model = SVC(kernel=kernel)

    # Train the model
    model.fit(X_train, np.ravel(y_train))

    # Make predictions
    y_pred = model.predict(X_test)

    # Calculate accuracy
    accuracy = accuracy_score(y_test, y_pred)
    print(f"Accuracy with {kernel} kernel: {accuracy:.2f}")

# Tune hyperparameters (C and gamma) for RBF kernel
def tune_hyperparameters(C_values, gamma_values):
    best_accuracy = 0
    best_params = {}

    # Iterate over C and gamma values
    for C in C_values:
        for gamma in gamma_values:
            model = SVC(kernel="rbf", C=C, gamma=gamma)
            model.fit(X_train, np.ravel(y_train))
            predictions = model.predict(X_test)
            accuracy = accuracy_score(y_test, predictions)

            if accuracy > best_accuracy:
                best_accuracy = accuracy
                best_params = {"C": C, "gamma": gamma}

    return best_accuracy, best_params

# Call the hyperparameter tuning function
C_values = [0.01, 0.1, 1, 10, 100]
gamma_values = [0.01, 0.1, 1]

best_accuracy, best_params = tune_hyperparameters(
    C_values, gamma_values
)

print(f"Best Accuracy: {best_accuracy:.2f} with parameters: {best_params}")

# Visualize the decision boundary
def plot_decision_boundary(model, X, y):
    y_min, y_max = X["Feature2"].min() - 0.5, X["Feature2"].max() + 0.5
    xx, yy = np.meshgrid(
        np.arange(X["Feature1"].min() - 0.5,
                  X["Feature1"].max() + 0.5, 0.01),
        np.arange(y_min, y_max, 0.01)
    )

    # Predict for all points in the grid
    Z = model.predict(np.c_[xx.ravel(), yy.ravel()])
    Z = Z.reshape(xx.shape)

    # Plot the decision boundary
    plt.figure(figsize=(10, 6))
    plt.contourf(xx, yy, Z, alpha=0.8, cmap=plt.cm.coolwarm)
    plt.scatter(X["Feature1"], X["Feature2"], c=np.ravel(y),
                edgecolor="k", cmap=plt.cm.coolwarm)
    plt.title("SVM Decision Boundary")
    plt.xlabel("Feature 1")
    plt.ylabel("Feature 2")
    plt.savefig("decision_boundary.png")
    plt.show()

# Fit the best RBF model
best_model = SVC(
    kernel="rbf",
    C=best_params["C"],
    gamma=best_params["gamma"]
)

best_model.fit(X_train, np.ravel(y_train))

# Plot decision boundary for RBF kernel
plot_decision_boundary(best_model, X_test, y_test)
