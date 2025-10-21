require("dotenv").config();
const jwt = require("jsonwebtoken");
const sanitizeHTML = require("sanitize-html");
const bcrypt = require("bcrypt");
const cookieParser = require('cookie-parser');
const express = require("express");

// Database setup
const db = require("better-sqlite3")("ourapp.db");
db.pragma("journal_mode=WAL");

// Create tables
try {
    db.prepare(`
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT NOT NULL UNIQUE,
            password TEXT NOT NULL
        )
    `).run();

    db.prepare(`
        CREATE TABLE IF NOT EXISTS posts (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            createdDate TEXT,
            title TEXT NOT NULL,
            body TEXT NOT NULL,
            authorid INTEGER,
            FOREIGN KEY (authorid) REFERENCES users(id)
        )
    `).run();
    console.log("Database tables initialized successfully");
} catch (error) {
    console.error("Database initialization error:", error);
}

const app = express();

// Middleware
app.set("view engine", "ejs");
app.use(express.urlencoded({ extended: false }));
app.use(express.static("public"));
app.use(cookieParser());

// Authentication middleware - FIXED: Proper function parameters
app.use(function(req, res, next) {
    // Initialize template variables
    res.locals.errors = [];
    res.locals.user = false;
    
    // Check for authentication token
    try {
        if (req.cookies && req.cookies.ourSimpleApp) {
            const decoded = jwt.verify(req.cookies.ourSimpleApp, process.env.JWTSECRET);
            req.user = decoded;
            res.locals.user = decoded;
        } else {
            req.user = false;
            res.locals.user = false;
        }
    } catch (err) {
        // If token is invalid, clear it
        req.user = false;
        res.locals.user = false;
        res.clearCookie("ourSimpleApp");
    }
    
    next();
});

// Routes

// Homepage
app.get("/", function(req, res) {
    if (req.user) {
        // User is logged in - show dashboard
        try {
            const postsStatement = db.prepare("SELECT * FROM posts WHERE authorid = ? ORDER BY id DESC");
            const posts = postsStatement.all(req.user.userid);
            return res.render("dashboard", { posts: posts });
        } catch (error) {
            console.error("Database error in dashboard:", error);
            return res.render("dashboard", { posts: [] });
        }
    } else {
        // User is not logged in - show homepage
        res.render("homepage");
    }
});

// Login page
app.get("/login", function(req, res) {
    res.render("login");
});

// Login form submission
app.post("/login", function(req, res) {
    const errors = [];
    
    // Validate input
    if (!req.body.username || typeof req.body.username !== "string" || req.body.username.trim() === "") {
        errors.push("Invalid username/password.");
    }
    
    if (!req.body.password || typeof req.body.password !== "string" || req.body.password === "") {
        errors.push("Invalid username/password.");
    }
    
    if (errors.length > 0) {
        return res.render("login", { errors: errors });
    }
    
    // Clean input
    const username = req.body.username.trim();
    const password = req.body.password;
    
    try {
        // Find user in database
        const userStatement = db.prepare("SELECT * FROM users WHERE username = ?");
        const user = userStatement.get(username);
        
        if (!user) {
            errors.push("Invalid username/password.");
            return res.render("login", { errors: errors });
        }
        
        // Check password
        const passwordMatch = bcrypt.compareSync(password, user.password);
        if (!passwordMatch) {
            errors.push("Invalid username/password.");
            return res.render("login", { errors: errors });
        }
        
        // Create JWT token
        const token = jwt.sign(
            {
                userid: user.id,
                username: user.username,
                exp: Math.floor(Date.now() / 1000) + (60 * 60 * 24) // 24 hours
            },
            process.env.JWTSECRET
        );
        
        // Set cookie
        res.cookie("ourSimpleApp", token, {
            httpOnly: true,
            secure: false,
            sameSite: "strict",
            maxAge: 1000 * 60 * 60 * 24
        });
        
        res.redirect("/");
        
    } catch (error) {
        console.error("Login error:", error);
        errors.push("Server error during login");
        return res.render("login", { errors: errors });
    }
});

// Logout
app.get("/logout", function(req, res) {
    res.clearCookie("ourSimpleApp");
    res.redirect("/");
});

// Authentication middleware function
function requireAuth(req, res, next) {
    if (req.user) {
        next();
    } else {
        res.redirect("/login");
    }
}

// Create post page
app.get("/create-post", requireAuth, function(req, res) {
    res.render("create-post");
});

// Post validation function - FIXED: Proper parameter
function validatePost(requestBody) {
    const errors = [];
    
    const title = requestBody.title || "";
    const body = requestBody.body || "";
    
    // Sanitize and validate title
    const cleanTitle = sanitizeHTML(title.toString().trim(), { 
        allowedTags: [], 
        allowedAttributes: {} 
    });
    
    if (!cleanTitle) {
        errors.push("You must provide a title.");
    }
    
    // Sanitize and validate body
    const cleanBody = sanitizeHTML(body.toString().trim(), { 
        allowedTags: [], 
        allowedAttributes: {} 
    });
    
    if (!cleanBody) {
        errors.push("You must provide content.");
    }
    
    return {
        errors: errors,
        title: cleanTitle,
        body: cleanBody
    };
}

// Create post form submission
app.post("/create-post", requireAuth, function(req, res) {
    const validation = validatePost(req.body);
    
    if (validation.errors.length > 0) {
        return res.render("create-post", { errors: validation.errors });
    }
    
    try {
        const insertStatement = db.prepare(`
            INSERT INTO posts (title, body, authorid, createdDate) 
            VALUES (?, ?, ?, ?)
        `);
        
        const result = insertStatement.run(
            validation.title,
            validation.body,
            req.user.userid,
            new Date().toISOString()
        );
        
        res.redirect(`/post/${result.lastInsertRowid}`);
        
    } catch (error) {
        console.error("Create post error:", error);
        return res.render("create-post", { errors: ["Server error creating post"] });
    }
});

// View single post
app.get("/post/:id", function(req, res) {
    try {
        const postId = parseInt(req.params.id);
        const statement = db.prepare(`
            SELECT posts.*, users.username 
            FROM posts 
            INNER JOIN users ON posts.authorid = users.id 
            WHERE posts.id = ?
        `);
        const post = statement.get(postId);
        
        if (!post) {
            return res.redirect("/");
        }
        
        res.render("single-post", { post: post });
        
    } catch (error) {
        console.error("Error loading post:", error);
        res.redirect("/");
    }
});

// Edit post page
app.get("/edit-post/:id", requireAuth, function(req, res) {
    try {
        const postId = parseInt(req.params.id);
        const statement = db.prepare("SELECT * FROM posts WHERE id = ?");
        const post = statement.get(postId);
        
        if (!post) {
            return res.redirect("/");
        }
        
        if (post.authorid !== req.user.userid) {
            return res.redirect("/");
        }
        
        res.render("edit-post", { post: post });
        
    } catch (error) {
        console.error("Edit post error:", error);
        res.redirect("/");
    }
});

// Edit post form submission
app.post("/edit-post/:id", requireAuth, function(req, res) {
    try {
        const postId = parseInt(req.params.id);
        
        // Verify post exists and user owns it
        const statement = db.prepare("SELECT * FROM posts WHERE id = ?");
        const post = statement.get(postId);
        
        if (!post || post.authorid !== req.user.userid) {
            return res.redirect("/");
        }
        
        // Validate input
        const validation = validatePost(req.body);
        if (validation.errors.length > 0) {
            return res.render("edit-post", { 
                errors: validation.errors, 
                post: post 
            });
        }
        
        // Update post
        const updateStatement = db.prepare(`
            UPDATE posts SET title = ?, body = ? WHERE id = ?
        `);
        updateStatement.run(validation.title, validation.body, postId);
        
        res.redirect(`/post/${postId}`);
        
    } catch (error) {
        console.error("Update post error:", error);
        res.redirect("/");
    }
});

// Delete post
app.post("/delete-post/:id", requireAuth, function(req, res) {
    try {
        const postId = parseInt(req.params.id);
        
        // Verify post exists and user owns it
        const statement = db.prepare("SELECT * FROM posts WHERE id = ?");
        const post = statement.get(postId);
        
        if (!post || post.authorid !== req.user.userid) {
            return res.redirect("/");
        }
        
        // Delete post
        const deleteStatement = db.prepare("DELETE FROM posts WHERE id = ?");
        deleteStatement.run(postId);
        
        res.redirect("/");
        
    } catch (error) {
        console.error("Delete post error:", error);
        res.redirect("/");
    }
});

// Registration form submission
app.post("/register", function(req, res) {
    const errors = [];
    
    // Validate and clean input
    const username = (req.body.username || "").toString().trim();
    const password = (req.body.password || "").toString();
    
    // Username validation
    if (!username) {
        errors.push("You must provide a username.");
    } else {
        if (username.length < 3) {
            errors.push("Username must be at least 3 characters.");
        }
        if (username.length > 10) {
            errors.push("Username cannot exceed 10 characters.");
        }
        if (!/^[a-zA-Z0-9]+$/.test(username)) {
            errors.push("Username can only contain letters and numbers.");
        }
    }
    
    // Password validation
    if (!password) {
        errors.push("You must provide a password.");
    } else {
        if (password.length < 12) {
            errors.push("Password must be at least 12 characters.");
        }
        if (password.length > 70) {
            errors.push("Password cannot exceed 70 characters.");
        }
    }
    
    // Check if username already exists
    if (username && errors.length === 0) {
        try {
            const userCheck = db.prepare("SELECT id FROM users WHERE username = ?");
            const existingUser = userCheck.get(username);
            if (existingUser) {
                errors.push("That username is already taken.");
            }
        } catch (error) {
            console.error("Database error during registration:", error);
            errors.push("Server error during registration.");
        }
    }
    
    if (errors.length > 0) {
        return res.render("homepage", { errors: errors });
    }
    
    try {
        // Hash password and create user
        const hashedPassword = bcrypt.hashSync(password, 10);
        
        const insertStatement = db.prepare("INSERT INTO users (username, password) VALUES (?, ?)");
        const result = insertStatement.run(username, hashedPassword);
        
        // Create JWT token and log user in
        const token = jwt.sign(
            {
                userid: result.lastInsertRowid,
                username: username,
                exp: Math.floor(Date.now() / 1000) + (60 * 60 * 24)
            },
            process.env.JWTSECRET
        );
        
        res.cookie("ourSimpleApp", token, {
            httpOnly: true,
            secure: false,
            sameSite: "strict",
            maxAge: 1000 * 60 * 60 * 24
        });
        
        res.redirect("/");
        
    } catch (error) {
        console.error("Registration error:", error);
        return res.render("homepage", { errors: ["Server error during registration"] });
    }
});

// Start server
const PORT = process.env.PORT || 3000;
app.listen(PORT, function() {
    console.log(`Server running on http://localhost:${PORT}`);
});