---
layout: portfolio-home
permalink: /
title: "Subhajit Bag | Georgia Tech | AI Infrastructure"
description: "Georgia Tech CS master's student building AI infrastructure, retrieval systems, and reliable AI applications. Available full-time starting Summer 2027."
author_profile: false
redirect_from:
  - /about/
  - /about.html
---
<section class="home-hero" aria-labelledby="intro-title">
  <div>
    <h1 id="intro-title">I build <span>AI infrastructure, retrieval systems, and reliable AI applications.</span></h1>
    <p class="hero-statement">I work on video query systems in Georgia Tech's Data to Insights Lab. I previously worked at Zoox and American Express.</p>
    <p class="hero-description">Seeking full-time opportunities in Applied AI, ML Engineering, AI Evaluation, and AI Infrastructure starting Summer 2027.</p>
    <div class="home-actions">
      <a class="home-button" href="{{ '/files/Subhajit_Bag_CV.pdf' | relative_url }}" download>Download CV (PDF, Dec 2026)</a>
      <a class="home-button" href="mailto:{{ site.author.email }}">Email me</a>
    </div>
  </div>
  <figure class="portrait-card">
    <img src="{{ '/images/profile.webp' | relative_url }}" alt="Subhajit Bag" width="204" height="192" fetchpriority="high">
    <figcaption><span class="status-dot" aria-hidden="true"></span>M.S. Computer Science · Georgia Tech</figcaption>
  </figure>
</section>

<div class="affiliation-strip" aria-label="Education and selected experience"><span>Georgia Tech</span><span>Zoox</span><span>American Express</span><span>IIT Kharagpur</span></div>

<section class="home-section" aria-labelledby="papers-title">
  <div class="section-heading"><div><h2 id="papers-title">First-author publications</h2></div><a class="home-link" href="{{ '/publications/' | relative_url }}">All publications ↗</a></div>
  {% for paper in site.publications reversed %}
  <article class="paper-row"><span class="paper-year">{{ paper.date | date: '%Y' }}</span><div><p class="paper-venue">{{ paper.venue }}</p><h3><a href="{{ paper.link }}">{{ paper.title }} <span aria-hidden="true">↗</span></a></h3><p class="paper-authors">{{ paper.authors }}</p></div></article>
  {% endfor %}
</section>

<section class="home-section" id="current-work" aria-labelledby="work-title">
  <div class="section-heading"><div><p class="eyebrow">01 / Current research and recent work</p><h2 id="work-title">Evidence first, then the answer.</h2></div><a class="home-link" href="{{ '/cv/' | relative_url }}">Full experience ↗</a></div>
  <div class="work-grid">
    <article class="work-card">
      <div class="card-topline"><span>Industry / Zoox</span><span>May — Aug 2026</span></div>
      <h3>Evaluating an agentic knowledge base against real tasks.</h3>
      <p class="card-role">Agentic AI Intern · Foster City, CA</p>
      <p>I developed an agentic knowledge-base framework for CAD workflows, document retrieval, and LLM tool calling into SAP systems.</p>
      <p>On an 84-question benchmark, fully correct and source-grounded responses improved from 50/84 (59.5%) to 62/84 (73.8%) across five evaluation dimensions.</p>
      <ul class="topic-tags" aria-label="Internship topics"><li>Agent evaluation</li><li>RAG</li><li>LoRA / QLoRA</li></ul>
    </article>
    <article class="work-card research-card">
      <div class="card-topline"><span>WayPoint / current research</span><span>Aug 2026 — Present</span></div>
      <h3>Natural-language video queries that can be inspected.</h3>
      <p class="card-role">Multimodal video retrieval and query engine</p>
      <p>I compile requests into appearance, motion, spatial, and temporal predicates over YOLO detections and tracked objects, then rank candidate clips with CLIP embeddings and predicate scores.</p>
      <p>A completed validation run checks 16,991 embedding records and deterministic recomputation behavior; human relevance labels are the next evaluation layer.</p>
      <ul class="topic-tags" aria-label="Research topics"><li>Video retrieval</li><li>CLIP embeddings</li><li>Spatio-temporal queries</li></ul>
      <a class="home-link" href="{{ '/portfolio/video-querying/' | relative_url }}">Architecture and validation ↗</a>
    </article>
  </div>
</section>

<section class="home-section" aria-labelledby="experience-title">
  <div class="section-heading"><div><p class="eyebrow">02 / Selected experience</p><h2 id="experience-title">Methods that survive real operating constraints.</h2></div></div>
  <div class="interest-grid">
    <article><span class="interest-number">01</span><h3>American Express</h3><p>Built RAG and agentic-assistant prototypes; contributed model evaluation and governance workflows supporting 290+ teams and reducing validation turnaround by 30%.</p></article>
    <article><span class="interest-number">02</span><h3>Data valuation at scale</h3><p>Implemented CUDA-accelerated Data Shapley workflows for more than one million samples, reducing compute cost by 50% while keeping the question focused on training-data value—not feature attribution.</p></article>
    <article><span class="interest-number">03</span><h3>Truminds</h3><p>Built telemetry and low-latency inference workflows over more than 1 TB/day; reduced a server-event diagnosis workflow from minutes to under two seconds.</p></article>
  </div>
</section>

<section class="home-section background-grid" aria-labelledby="background-title">
  <div>
    <h2 id="background-title">Academic background</h2>
    <p><a href="{{ '/research/' | relative_url }}">Master's research with Professor Kexin Rong in the Data to Insights Lab</a></p>
  </div>
  <div class="education-card">
    <h3>Education</h3>
    <p><strong>Georgia Institute of Technology</strong><br>M.S. in Computer Science · Aug 2025–May 2027<br><span>GPA: 4.0 / 4.0</span><br>Coursework in Graduate Algorithms, Computer Vision, and Knowledge-Based AI.</p>
    <p><strong>Indian Institute of Technology Kharagpur</strong><br>Undergraduate studies, 2019-2023<br>Coursework in algorithms, databases, operating systems, and statistics. <a href="{{ '/publications/' | relative_url }}">Undergraduate research and publications</a>.</p>
  </div>
</section>

<section class="home-closing" aria-labelledby="contact-title">
  <p class="eyebrow">Let’s compare notes</p>
  <h2 id="contact-title">Interested in reliable ML systems?</h2>
  <p>I welcome conversations about retrieval evaluation, multimodal systems, and practical methods for making model outputs easier to inspect.</p>
  <a class="home-link" href="mailto:{{ site.author.email }}">Get in touch ↗</a>
</section>
