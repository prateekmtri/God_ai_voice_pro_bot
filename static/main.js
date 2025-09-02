import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

document.addEventListener('DOMContentLoaded', () => {

    // --- 3D SCENE SETUP ---
    let scene, camera, renderer, aiCore, composer, controls;
    let particles, clock;

    function init3D() {
        scene = new THREE.Scene();
        clock = new THREE.Clock();
        camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);
        camera.position.z = 5;

        renderer = new THREE.WebGLRenderer({
            canvas: document.getElementById('three-canvas'),
            antialias: true,
            alpha: true,
        });
        renderer.setSize(window.innerWidth, window.innerHeight);
        renderer.setPixelRatio(window.devicePixelRatio);

        // --- AI Core Geometry ---
        const coreGeometry = new THREE.IcosahedronGeometry(1, 4);
        const coreMaterial = new THREE.MeshStandardMaterial({
            color: 0x00aeff,
            emissive: 0x00aeff,
            emissiveIntensity: 1,
            metalness: 0.8,
            roughness: 0.2,
            wireframe: true,
        });
        aiCore = new THREE.Mesh(coreGeometry, coreMaterial);
        scene.add(aiCore);
        
        // --- Inner Glow ---
        const innerGlowGeometry = new THREE.SphereGeometry(0.95, 32, 32);
        const innerGlowMaterial = new THREE.ShaderMaterial({
            uniforms: {
                'c': { type: 'f', value: 0.4 },
                'p': { type: 'f', value: 4.0 },
                glowColor: { type: 'c', value: new THREE.Color(0xff00ff) },
            },
            vertexShader: `
                varying vec3 vNormal;
                void main() {
                    vNormal = normalize( normalMatrix * normal );
                    gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
                }
            `,
            fragmentShader: `
                uniform vec3 glowColor;
                uniform float c;
                uniform float p;
                varying vec3 vNormal;
                void main() {
                    float intensity = pow( c - dot( vNormal, vec3( 0.0, 0.0, 1.0 ) ), p );
                    gl_FragColor = vec4( glowColor, 1.0 ) * intensity;
                }
            `,
            side: THREE.BackSide,
            blending: THREE.AdditiveBlending,
            transparent: true,
        });
        const innerGlow = new THREE.Mesh(innerGlowGeometry, innerGlowMaterial);
        aiCore.add(innerGlow);


        // --- Starfield ---
        const particleCount = 5000;
        const positions = new Float32Array(particleCount * 3);
        for (let i = 0; i < particleCount; i++) {
            positions[i * 3] = (Math.random() - 0.5) * 100;
            positions[i * 3 + 1] = (Math.random() - 0.5) * 100;
            positions[i * 3 + 2] = (Math.random() - 0.5) * 100;
        }
        const particlesGeometry = new THREE.BufferGeometry();
        particlesGeometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
        const particlesMaterial = new THREE.PointsMaterial({
            color: 0xffffff,
            size: 0.05,
            transparent: true,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
        });
        particles = new THREE.Points(particlesGeometry, particlesMaterial);
        scene.add(particles);

        // --- Lighting ---
        const ambientLight = new THREE.AmbientLight(0xffffff, 0.1);
        scene.add(ambientLight);
        const pointLight = new THREE.PointLight(0x00aeff, 5, 100);
        pointLight.position.set(0, 0, 10);
        scene.add(pointLight);

        // --- Post-processing (Bloom) ---
        const renderScene = new RenderPass(scene, camera);
        const bloomPass = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 1.5, 0.4, 0.85);
        bloomPass.threshold = 0.2;
        bloomPass.strength = 1.2;
        bloomPass.radius = 0.5;
        composer = new EffectComposer(renderer);
        composer.addPass(renderScene);
        composer.addPass(bloomPass);

        // --- Controls ---
        controls = new OrbitControls(camera, renderer.domElement);
        controls.enableDamping = true;
        controls.enableZoom = false;
        controls.enablePan = false;
        
        window.addEventListener('resize', onWindowResize);
        animate();
    }

    function onWindowResize() {
        camera.aspect = window.innerWidth / window.innerHeight;
        camera.updateProjectionMatrix();
        renderer.setSize(window.innerWidth, window.innerHeight);
        composer.setSize(window.innerWidth, window.innerHeight);
    }

    let coreState = {
        isRecording: false,
        isProcessing: false,
        energy: 1.0,
    };

    function animate() {
        requestAnimationFrame(animate);
        const elapsedTime = clock.getElapsedTime();
        
        // Idle animation
        aiCore.rotation.y = elapsedTime * 0.1;
        aiCore.rotation.x = elapsedTime * 0.05;

        // State-based animation
        if(coreState.isRecording) {
            coreState.energy = Math.min(2.5, coreState.energy + 0.1);
        } else if (coreState.isProcessing) {
            aiCore.rotation.y += 0.05;
            coreState.energy = Math.max(1.0, coreState.energy - 0.05);
        } else {
             coreState.energy = Math.max(1.0, coreState.energy - 0.05);
        }
        
        aiCore.material.emissiveIntensity = coreState.energy;
        aiCore.scale.setScalar(1 + (coreState.energy - 1) * 0.1);

        particles.rotation.y = elapsedTime * 0.02;
        controls.update();
        composer.render();
    }
    
    // --- CORE APP LOGIC (WebSocket, Audio, etc.) ---
    const recordBtn = document.getElementById("recordBtn");
    const btnIcon = document.getElementById("btnIcon");
    const audioPlayer = document.getElementById("llmBotAudio");
    const statusDisplay = document.getElementById("llmBotStatus");
    const transcriptionDisplay = document.getElementById("streamTranscription");
    const introOverlay = document.getElementById('intro-overlay');

    let socket, stream, audioContext, scriptProcessor, mediaStreamSource;
    let audioPlaying = false, isRecording = false;
    let receivedAudioChunks = [];
    let chatHistory = [];

    const setStatus = (message) => { statusDisplay.textContent = message; };

    const updateChatDisplay = () => {
        let chatHTML = '';
        chatHistory.forEach(msg => {
            const sender = msg.type === 'user' ? 'USER' : 'CIRCUIT A.I.';
            chatHTML += `
                <div class="chat-message ${msg.type}-message">
                    <div class="message-header">${sender}</div>
                    <div class="message-content">${msg.text}</div>
                </div>`;
        });
        transcriptionDisplay.innerHTML = chatHTML;
        transcriptionDisplay.parentElement.scrollTop = transcriptionDisplay.parentElement.scrollHeight;
    };

    const playFinalAudio = () => {
        if (receivedAudioChunks.length > 0 && !audioPlaying) {
            audioPlaying = true;
            const blob = new Blob(receivedAudioChunks, { type: 'audio/wav' });
            audioPlayer.src = URL.createObjectURL(blob);
            audioPlayer.play().catch(e => console.error("Audio playback error:", e));
        } else {
            resetUI();
        }
    };

    audioPlayer.onended = () => {
        audioPlaying = false;
        if (audioPlayer.src.startsWith('blob:')) URL.revokeObjectURL(audioPlayer.src);
        receivedAudioChunks = [];
        resetUI();
    };
    
    const resetUI = () => {
        recordBtn.disabled = false;
        coreState.isProcessing = false;
        btnIcon.innerHTML = '<i class="fas fa-microphone"></i>';
        setStatus("AWAITING COMMAND");
    };

    const startStreaming = async () => {
        try {
            isRecording = true;
            coreState.isRecording = true;
            receivedAudioChunks = [];
            
            socket = new WebSocket(`ws://${window.location.host}/ws`);

            socket.onopen = async () => {
                setStatus("TRANSMITTING...");
                btnIcon.innerHTML = '<i class="fas fa-stop"></i>';
                stream = await navigator.mediaDevices.getUserMedia({ audio: true });
                audioContext = new (window.AudioContext || window.webkitAudioContext)();
                if (audioContext.state === 'suspended') await audioContext.resume();
                mediaStreamSource = audioContext.createMediaStreamSource(stream);
                scriptProcessor = audioContext.createScriptProcessor(4096, 1, 1);
                scriptProcessor.onaudioprocess = e => {
                    const input = e.inputBuffer.getChannelData(0);
                    const downsampled = downsampleBuffer(input, audioContext.sampleRate, 16000);
                    const pcm = to16BitPCM(downsampled);
                    if (socket.readyState === WebSocket.OPEN) socket.send(pcm.buffer);
                };
                mediaStreamSource.connect(scriptProcessor);
                scriptProcessor.connect(audioContext.destination);
            };

            socket.onmessage = (event) => {
                const data = JSON.parse(event.data);
                switch(data.type) {
                    case "EndOfTurnTranscript":
                        if (data.text.trim()) {
                            chatHistory.push({ type: 'user', text: data.text });
                            updateChatDisplay();
                            coreState.isRecording = false;
                            coreState.isProcessing = true;
                            btnIcon.innerHTML = '<i class="fas fa-sync-alt fa-spin"></i>';
                            setStatus("PROCESSING...");
                        }
                        break;
                    case "LLMStreamChunk":
                         let lastMsg = chatHistory[chatHistory.length - 1];
                        if (lastMsg && lastMsg.type === 'bot') {
                            lastMsg.text += data.text;
                        } else {
                            chatHistory.push({ type: 'bot', text: data.text });
                        }
                        updateChatDisplay();
                        break;
                    case "LLMStreamComplete":
                        if (chatHistory.length > 0 && chatHistory[chatHistory.length - 1].type === 'bot') {
                           chatHistory[chatHistory.length - 1].text = data.complete_response;
                           updateChatDisplay();
                        }
                        break;
                    case "MurfAudioChunk":
                        if (data.audio) {
                            const audioData = atob(data.audio);
                            const bytes = new Uint8Array(audioData.length);
                            for (let i = 0; i < audioData.length; i++) bytes[i] = audioData.charCodeAt(i);
                            receivedAudioChunks.push(bytes.buffer);
                        }
                        break;
                    case "MurfStreamComplete":
                        playFinalAudio();
                        break;
                }
            };
            socket.onclose = () => { cleanUp(); };
            socket.onerror = (err) => { console.error("Socket Error:", err); cleanUp(); };
        } catch (err) {
            console.error("Mic/Stream Error:", err);
            setStatus("ERROR: ACCESS DENIED");
            isRecording = false;
        }
    };
    
    const stopStreaming = () => {
        if (socket && socket.readyState === WebSocket.OPEN) socket.close();
        cleanUp();
        isRecording = false;
    };

    const cleanUp = () => {
        if (scriptProcessor) scriptProcessor.disconnect();
        if (mediaStreamSource) mediaStreamSource.disconnect();
        if (stream) stream.getTracks().forEach(track => track.stop());
        coreState.isRecording = false;
        if(!audioPlaying) resetUI();
    };

    const toggleRecording = () => {
        if (isRecording) stopStreaming();
        else startStreaming();
    };

    const initApp = async () => {
        introOverlay.style.opacity = '0'; // Start fade out
        
        init3D();
        
        try {
            await navigator.mediaDevices.getUserMedia({ audio: true });
            recordBtn.disabled = false;
            recordBtn.onclick = toggleRecording;
            setStatus("AWAITING COMMAND");
        } catch (err) {
            setStatus("MICROPHONE ACCESS DENIED");
            recordBtn.disabled = true;
        }
    };
    
    // Start app after intro animation
    setTimeout(initApp, 4500);


    // --- AUDIO UTILS ---
    const downsampleBuffer = (buffer, inputRate, outputRate) => {
        if (inputRate === outputRate) return buffer;
        const rate = inputRate / outputRate;
        const newLength = Math.round(buffer.length / rate);
        const result = new Float32Array(newLength);
        let offsetResult = 0, offsetBuffer = 0;
        while (offsetResult < result.length) {
            const nextOffset = Math.round((offsetResult + 1) * rate);
            let accum = 0, count = 0;
            for (let i = offsetBuffer; i < nextOffset && i < buffer.length; i++) {
                accum += buffer[i];
                count++;
            }
            result[offsetResult] = accum / count;
            offsetResult++;
            offsetBuffer = nextOffset;
        }
        return result;
    };
    const to16BitPCM = (input) => {
        const pcm = new Int16Array(input.length);
        for (let i = 0; i < input.length; i++) {
            let s = Math.max(-1, Math.min(1, input[i]));
            pcm[i] = s < 0 ? s * 0x8000 : s * 0x7FFF;
        }
        return pcm;
    };
});