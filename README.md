# Yara: Assistant for Reasoning and Analysis

**Project Website:** [algovisualizer.pages.dev](http://algovisualizer.pages.dev)

[Design and Development Team](./contributors.md)

## 🎯 Project Goals

This project aims to redesign and develop an interactive system for teaching, practicing, assessing, and visualizing algorithms. The core architecture, consisting of three independent layers—**Recorder, Framer, and Renderer**—has been preserved, while new educational and interactive features have been developed in the web application.

The main features include:

- Manual data input, random data generation, and pattern-based data generation.
- Algorithm execution control and navigation between different execution steps.
- **Synchronization of visual execution with pseudocode**, including highlighting the current line and displaying step descriptions.
- **Learn, Practice, and Test** sections for each algorithm.
- Direct comparison of two algorithms using the same input data.
- A testing system with three difficulty levels: Easy, Medium, and Hard.
- Support for Persian and English languages, including RTL/LTR layouts.
- Light and dark themes.
- Generation of LaTeX output corresponding to the current algorithm execution.
- Dynamic management of educational content and test data using a database.
- Support for visualizing custom algorithms in supported algorithm categories.

The system includes the following predefined algorithms: **Bubble Sort, Selection Sort, Insertion Sort, Merge Sort, Quick Sort, Linear Search, Binary Search, DFS, BFS, Dijkstra, and A\***.

In addition to these algorithms, the **Custom Algorithms** section allows users to execute their own Python code and visualize the resulting changes. In the current version, this feature supports selected algorithm categories, including sorting, stacks, and queues.

---

## 🏗️ Overall Architecture

The project is organized as a **Monorepo**. Its visualization core consists of three independent modules, whose outputs are consumed by example applications:

```text
Final Project/                      ← Workspace root
├─ modules/
│  ├─ recorder/                     ← typescript-recorder
│  │                                  Records algorithm events
│  │
│  ├─ framer/                       ← typescript-framer
│  │                                  Converts events into execution frames
│  │
│  └─ renderer/                     ← typescript-angular-renderer
│                                     Web and LaTeX output
│
└─ examples/
   ├─ web-examples/                 ← ★ Main and actively developed application
   │                                  Angular web application
   │
   └─ latex-examples/               ← Standalone LaTeX/PDF output examples
```

The three main layers of the visualization core are:

| Layer | Responsibility |
|---|---|
| **Recorder** | Records algorithm execution events, such as comparisons and swaps. |
| **Framer** | Converts recorded events into a sequence of complete execution-state frames. |
| **Renderer** | Converts frames into final output, including web visualization and LaTeX output. |

This architecture separates the logic responsible for recording and processing execution steps from the way those steps are presented.

---

## 🗄️ Database and Backend

The system uses **Supabase** for data management and user account functionality.

The following information is stored in the database:

- User account information and authentication data.
- Educational content for algorithms.
- Data used in tests.
- User test results.

Algorithm educational content includes information such as introductions, operating principles, time and space complexity, advantages and disadvantages, applications, and implementation details. This content is maintained in both Persian and English.

Guest users can also access the system's public features, including Learn, Practice, Compare, and Test. Account-related information, such as test result history, is stored for authenticated users.

The test-level progress of guest users is stored in the browser's local storage.

---

## 🚀 Quick Start

The main application is located in the `examples/web-examples` directory.

### Prerequisites

- Node.js
- npm

### 1. Build the Core Modules

First, build all three core modules. Due to their dependencies, they must be built in the following order:

```bash
cd modules/recorder
npm install
npm run build

cd ../framer
npm install
npm run build

cd ../renderer
npm install
npm run build
```

Whenever changes are made to one of the core modules, that module must be rebuilt for the changes to take effect in the web application.

### 2. Run the Web Application

Navigate to the main application directory:

```bash
cd examples/web-examples
npm install
ng serve
```

Then open the application in your browser:

```text
http://localhost:4200
```

This is the **main application and the project's final user interface**, containing the Learn, Practice, Test, Compare, and Custom Algorithms features.

---

## 🧩 Custom Algorithm Visualization

In addition to predefined algorithms, the system allows users to execute their own Python code and visualize the resulting changes.

In this section, events generated during code execution are used to create visualization steps. This makes it possible to observe actual data structure changes throughout execution. For example, element swaps in sorting algorithms and data insertion or removal in stack and queue operations are displayed visually.

This feature currently supports selected algorithm categories, and its architecture can be extended to accommodate additional categories.

---

## 📄 LaTeX Output

LaTeX output is available in the **main web application** through the Practice page. Based on the algorithm, input data, and current execution state, the system generates LaTeX code corresponding to that specific execution.

This output can be used to document algorithm execution or prepare educational materials.

In the current version, the web application **generates LaTeX code but does not automatically convert it into PDF files**.

For direct PDF generation, the `examples/latex-examples` directory contains standalone algorithm execution examples that can generate `.tex` and `.pdf` files.

---

## 📁 LaTeX and PDF Examples

The `examples/latex-examples` directory contains several standalone TypeScript example files that use the following modules:

- TypeScript Recorder
- TypeScript Framer
- TypeScript LaTeX Renderer

These examples execute an algorithm and generate LaTeX output.

After running an example, if LaTeX is installed, the generated `.tex` file is converted into a `.pdf` file using `pdflatex`.

### Prerequisites

- Node.js and npm
- A LaTeX distribution installed on the system
- The `pdflatex` command available globally in the command-line environment

### Installation

```bash
cd examples/latex-examples
npm install
```

### Running an Example

First, navigate to the `src` directory:

```bash
cd src
```

Then execute the desired file using `ts-node`:

```bash
npx ts-node name-of-file.ts
```

For example:

```bash
npx ts-node a-star.ts
```

### Output

Generated files are placed in the `src/output` directory. A separate directory is created for each example:

```text
src/output/a-star/

├─ a-star.tex
└─ a-star.pdf
```

Therefore, this directory serves a different purpose from `web-examples`: `web-examples` is the project's main interactive application, whereas `latex-examples` provides standalone examples for direct execution and LaTeX/PDF generation.

---

## 📁 Related Documentation

There are two dedicated README files for the main project components:

- `examples/web-examples/README.md` — Setup instructions and details of the main Angular application.
- `examples/latex-examples/README.md` — Instructions for running standalone LaTeX and PDF examples.

This README provides an overview of the project, its architecture, and setup instructions. Component-specific details are documented in the corresponding README files.

---

## 🧰 Tech Stack

| Component | Technology |
|---|---|
| Frontend | Angular 20, TypeScript, SCSS |
| Visualization Core | TypeScript — Recorder / Framer / Renderer |
| Project Structure | Monorepo |
| Backend | Supabase |
| Database | PostgreSQL via Supabase |
| Authentication | Supabase Auth |
| Document Output | LaTeX |
| PDF Generation in Standalone Examples | `pdflatex` |
| Icons | Solar Icons (`@solar-icons/angular`) |
| Design | Figma |
| Font | Vazirmatn |

---

## 🩹 Troubleshooting

### Changes to Core Modules Are Not Reflected in the Web Application

If changes made to one of the `recorder`, `framer`, or `renderer` modules do not appear in the web application, first rebuild the modified module.

If the problem persists, clear the Angular cache and restart the application:

```text
examples/web-examples/.angular/cache
```

### Solar Icons Fail to Install

Make sure that the `@solar-icons/angular` package is installed in the `examples/web-examples` directory.

### PDF Generation Fails in `latex-examples`

Make sure that LaTeX is installed on your system and that the following command is available in your command-line environment:

```bash
pdflatex --version
```

Also, make sure that the examples are executed from the following directory:

```text
examples/latex-examples/src
```

---

## 📑 Documentation

All documentation is in the [`docs/`](./docs) folder:

- **Contracts**:
    - [Recording Contract](./docs/contracts/recording.contract.md)
    - [Animation Contract](./docs/contracts/animation.contract.md)
  

- **Project Overview**: Full documentation of the framework.
