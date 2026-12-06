CREATE DATABASE IF NOT EXISTS school;
USE school;

CREATE TABLE departments (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  building TEXT NOT NULL
);

CREATE TABLE instructors (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  department_id INTEGER NOT NULL REFERENCES departments(id),
  salary INTEGER NOT NULL
);

CREATE TABLE students (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  major_id INTEGER NOT NULL REFERENCES departments(id),
  gpa REAL NOT NULL,
  email TEXT,
  enrolled_year INTEGER NOT NULL
);

CREATE TABLE courses (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  department_id INTEGER NOT NULL REFERENCES departments(id),
  instructor_id INTEGER NOT NULL REFERENCES instructors(id),
  credits INTEGER NOT NULL
);

CREATE TABLE enrollments (
  student_id INTEGER NOT NULL REFERENCES students(id),
  course_id INTEGER NOT NULL REFERENCES courses(id),
  semester TEXT NOT NULL,
  grade REAL,
  PRIMARY KEY (student_id, course_id)
);

INSERT INTO departments (id, name, building) VALUES
  (1, 'Computer Science', 'Turing Hall'),
  (2, 'Mathematics', 'Euler Center'),
  (3, 'Physics', 'Newton Wing'),
  (4, 'Literature', 'Bronte House'),
  (5, 'Economics', 'Keynes Hall');

INSERT INTO instructors (id, name, department_id, salary) VALUES
  (1, 'Dr. Ada Vance', 1, 118000),
  (2, 'Prof. Alan Grant', 1, 109000),
  (3, 'Dr. Sofia Klein', 2, 102000),
  (4, 'Dr. Neil Patel', 3, 98000),
  (5, 'Prof. Clara Diaz', 4, 91000);

INSERT INTO students (id, name, major_id, gpa, email, enrolled_year) VALUES
  (1, 'Alice Lin', 1, 3.9, 'alice@school.edu', 2023),
  (2, 'Bob Miller', 1, 3.4, 'bob@school.edu', 2024),
  (3, 'Charlie Brooks', 2, 3.9, NULL, 2023),
  (4, 'Diana Rossi', 3, 3.7, 'diana@school.edu', 2024),
  (5, 'Eve Kim', 2, 3.2, 'eve@school.edu', 2025),
  (6, 'Farah Noor', 4, 3.8, 'farah@school.edu', 2025);

INSERT INTO courses (id, code, title, department_id, instructor_id, credits) VALUES
  (101, 'CS101', 'Algorithms', 1, 1, 4),
  (102, 'CS204', 'Database Systems', 1, 2, 4),
  (103, 'MA110', 'Linear Algebra', 2, 3, 3),
  (104, 'PH105', 'Mechanics', 3, 4, 4),
  (105, 'LT201', 'Modern Fiction', 4, 5, 3);

INSERT INTO enrollments (student_id, course_id, semester, grade) VALUES
  (1, 101, 'Fall 2025', 95.0),
  (1, 102, 'Fall 2025', 92.0),
  (2, 101, 'Fall 2025', 84.0),
  (3, 103, 'Fall 2025', 91.0),
  (4, 104, 'Fall 2025', NULL),
  (5, 103, 'Fall 2025', 79.0);
