CREATE DATABASE IF NOT EXISTS company;
USE company;

CREATE TABLE departments (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  location TEXT NOT NULL,
  budget INTEGER NOT NULL
);

CREATE TABLE employees (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  role TEXT NOT NULL,
  department_id INTEGER NOT NULL REFERENCES departments(id),
  manager_id INTEGER REFERENCES employees(id),
  salary INTEGER NOT NULL,
  hire_date TEXT NOT NULL
);

CREATE TABLE projects (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  department_id INTEGER NOT NULL REFERENCES departments(id),
  lead_id INTEGER NOT NULL REFERENCES employees(id),
  status TEXT NOT NULL,
  budget INTEGER NOT NULL
);

INSERT INTO departments (id, name, location, budget) VALUES
  (1, 'Engineering', 'Austin', 600000),
  (2, 'Product', 'Seattle', 320000),
  (3, 'Analytics', 'Remote', 240000),
  (4, 'Operations', 'Chicago', 150000);

INSERT INTO employees (id, name, role, department_id, manager_id, salary, hire_date) VALUES
  (1, 'Maya Chen', 'VP Engineering', 1, NULL, 165000, '2021-02-15'),
  (2, 'Liam Carter', 'Staff Engineer', 1, 1, 125000, '2022-05-01'),
  (3, 'Nora Silva', 'Senior Engineer', 1, 1, 125000, '2022-09-12'),
  (4, 'Omar Hassan', 'Product Lead', 2, NULL, 140000, '2021-11-03'),
  (5, 'Priya Nair', 'Product Designer', 2, 4, 112000, '2023-03-20'),
  (6, 'Ethan Cole', 'Data Scientist', 3, 1, 118000, '2024-01-08');

INSERT INTO projects (id, title, department_id, lead_id, status, budget) VALUES
  (10, 'Query Engine v2', 1, 2, 'Active', 210000),
  (11, 'Telemetry Pipeline', 1, 3, 'Active', 175000),
  (12, 'Onboarding Redesign', 2, 5, 'Completed', 95000),
  (13, 'Retention Forecast', 3, 6, 'Active', 110000),
  (14, 'Billing Audit', 2, 4, 'Planned', 80000);
