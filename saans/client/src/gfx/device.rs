use glam::{Mat4, Vec2, Vec3, Vec4};
use std::collections::HashMap;
use wasm_bindgen::{JsCast, JsValue};
use web_sys::{
    HtmlCanvasElement, WebGl2RenderingContext as Gl, WebGlBuffer, WebGlContextAttributes,
    WebGlPowerPreference, WebGlProgram, WebGlTexture, WebGlUniformLocation, WebGlVertexArrayObject,
};

pub type Result<T> = std::result::Result<T, JsValue>;

pub fn open(canvas: &HtmlCanvasElement) -> Result<Gl> {
    let attributes = WebGlContextAttributes::new();
    attributes.set_alpha(false);
    attributes.set_antialias(true);
    attributes.set_stencil(true);
    attributes.set_power_preference(WebGlPowerPreference::HighPerformance);
    canvas
        .get_context_with_context_options("webgl2", &attributes)?
        .ok_or_else(|| JsValue::from_str("WebGL 2 is not available"))?
        .dyn_into::<Gl>()
        .map_err(JsValue::from)
}

pub struct Program {
    program: WebGlProgram,
    places: HashMap<String, WebGlUniformLocation>,
}

impl Program {
    pub fn new(gl: &Gl, vertex: &str, fragment: &str) -> Result<Self> {
        let program = gl.create_program().ok_or("no program")?;
        for (kind, source) in [(Gl::VERTEX_SHADER, vertex), (Gl::FRAGMENT_SHADER, fragment)] {
            let shader = gl.create_shader(kind).ok_or("no shader")?;
            gl.shader_source(&shader, source);
            gl.compile_shader(&shader);
            if !gl
                .get_shader_parameter(&shader, Gl::COMPILE_STATUS)
                .is_truthy()
            {
                return Err(gl.get_shader_info_log(&shader).unwrap_or_default().into());
            }
            gl.attach_shader(&program, &shader);
        }
        gl.link_program(&program);
        if !gl
            .get_program_parameter(&program, Gl::LINK_STATUS)
            .is_truthy()
        {
            return Err(gl.get_program_info_log(&program).unwrap_or_default().into());
        }
        let count = gl
            .get_program_parameter(&program, Gl::ACTIVE_UNIFORMS)
            .as_f64()
            .unwrap_or(0.0) as u32;
        let mut places = HashMap::new();
        for i in 0..count {
            if let Some(info) = gl.get_active_uniform(&program, i) {
                let name = info.name().trim_end_matches("[0]").to_owned();
                if let Some(place) = gl.get_uniform_location(&program, &name) {
                    places.insert(name, place);
                }
            }
        }
        Ok(Program { program, places })
    }

    pub fn bind<'a>(&'a self, gl: &'a Gl) -> Bound<'a> {
        gl.use_program(Some(&self.program));
        Bound { gl, program: self }
    }
}

#[derive(Clone, Copy)]
pub struct Bound<'a> {
    gl: &'a Gl,
    program: &'a Program,
}

impl Bound<'_> {
    fn at(&self, name: &str) -> Option<&WebGlUniformLocation> {
        self.program.places.get(name)
    }

    pub fn int(self, name: &str, v: i32) -> Self {
        self.gl.uniform1i(self.at(name), v);
        self
    }

    pub fn num(self, name: &str, v: f32) -> Self {
        self.gl.uniform1f(self.at(name), v);
        self
    }

    pub fn vec2(self, name: &str, v: Vec2) -> Self {
        self.gl.uniform2f(self.at(name), v.x, v.y);
        self
    }

    pub fn vec3(self, name: &str, v: Vec3) -> Self {
        self.gl.uniform3f(self.at(name), v.x, v.y, v.z);
        self
    }

    pub fn vec3s(self, name: &str, v: &[Vec3]) -> Self {
        let flat: Vec<f32> = v.iter().flat_map(Vec3::to_array).collect();
        self.gl.uniform3fv_with_f32_array(self.at(name), &flat);
        self
    }

    pub fn vec4(self, name: &str, v: Vec4) -> Self {
        self.gl.uniform4f(self.at(name), v.x, v.y, v.z, v.w);
        self
    }

    pub fn vec4s(self, name: &str, v: &[f32]) -> Self {
        self.gl.uniform4fv_with_f32_array(self.at(name), v);
        self
    }

    pub fn mat4(self, name: &str, v: Mat4) -> Self {
        self.gl
            .uniform_matrix4fv_with_f32_array(self.at(name), false, &v.to_cols_array());
        self
    }
}

#[derive(Clone, Copy)]
pub enum Field {
    Floats(i32),
    Bytes,
    Shares,
}

impl Field {
    fn size(self) -> i32 {
        match self {
            Field::Floats(n) => n * 4,
            Field::Bytes | Field::Shares => 4,
        }
    }
}

pub struct Geometry {
    vao: WebGlVertexArrayObject,
    vertices: WebGlBuffer,
    stride: i32,
    count: i32,
    indexed: bool,
}

impl Geometry {
    pub fn new(gl: &Gl, fields: &[Field], data: &[u8], indices: Option<&[u32]>) -> Result<Self> {
        let vao = gl.create_vertex_array().ok_or("no vertex array")?;
        gl.bind_vertex_array(Some(&vao));
        let vertices = gl.create_buffer().ok_or("no buffer")?;
        gl.bind_buffer(Gl::ARRAY_BUFFER, Some(&vertices));
        gl.buffer_data_with_u8_array(Gl::ARRAY_BUFFER, data, Gl::STATIC_DRAW);
        let stride: i32 = fields.iter().map(|f| f.size()).sum();
        let mut offset = 0;
        for (i, field) in (0_u32..).zip(fields) {
            gl.enable_vertex_attrib_array(i);
            match *field {
                Field::Floats(n) => {
                    gl.vertex_attrib_pointer_with_i32(i, n, Gl::FLOAT, false, stride, offset);
                }
                Field::Bytes => {
                    gl.vertex_attrib_i_pointer_with_i32(i, 4, Gl::UNSIGNED_BYTE, stride, offset);
                }
                Field::Shares => {
                    gl.vertex_attrib_pointer_with_i32(
                        i,
                        4,
                        Gl::UNSIGNED_BYTE,
                        true,
                        stride,
                        offset,
                    );
                }
            }
            offset += field.size();
        }
        let mut count = i32::try_from(data.len()).unwrap_or(0) / stride;
        if let Some(indices) = indices {
            let buffer = gl.create_buffer().ok_or("no buffer")?;
            gl.bind_buffer(Gl::ELEMENT_ARRAY_BUFFER, Some(&buffer));
            gl.buffer_data_with_array_buffer_view(
                Gl::ELEMENT_ARRAY_BUFFER,
                &js_sys::Uint32Array::from(indices),
                Gl::STATIC_DRAW,
            );
            count = i32::try_from(indices.len()).unwrap_or(0);
        }
        gl.bind_vertex_array(None);
        Ok(Geometry {
            vao,
            vertices,
            stride,
            count,
            indexed: indices.is_some(),
        })
    }

    pub fn refill(&mut self, gl: &Gl, data: &[u8]) {
        gl.bind_buffer(Gl::ARRAY_BUFFER, Some(&self.vertices));
        gl.buffer_data_with_u8_array(Gl::ARRAY_BUFFER, data, Gl::DYNAMIC_DRAW);
        self.count = i32::try_from(data.len()).unwrap_or(0) / self.stride;
    }

    pub fn draw(&self, gl: &Gl) {
        gl.bind_vertex_array(Some(&self.vao));
        if self.indexed {
            gl.draw_elements_with_i32(Gl::TRIANGLES, self.count, Gl::UNSIGNED_INT, 0);
        } else {
            gl.draw_arrays(Gl::TRIANGLES, 0, self.count);
        }
    }
}

pub fn bytes(floats: &[f32]) -> Vec<u8> {
    floats.iter().flat_map(|f| f.to_le_bytes()).collect()
}

pub fn texture(gl: &Gl, canvas: &HtmlCanvasElement, wrap: u32) -> Result<WebGlTexture> {
    let texture = gl.create_texture().ok_or("no texture")?;
    gl.bind_texture(Gl::TEXTURE_2D, Some(&texture));
    gl.pixel_storei(Gl::UNPACK_PREMULTIPLY_ALPHA_WEBGL, 1);
    gl.tex_image_2d_with_u32_and_u32_and_html_canvas_element(
        Gl::TEXTURE_2D,
        0,
        Gl::RGBA8.cast_signed(),
        Gl::RGBA,
        Gl::UNSIGNED_BYTE,
        canvas,
    )?;
    gl.generate_mipmap(Gl::TEXTURE_2D);
    for (key, value) in [
        (Gl::TEXTURE_MIN_FILTER, Gl::LINEAR_MIPMAP_LINEAR),
        (Gl::TEXTURE_MAG_FILTER, Gl::LINEAR),
        (Gl::TEXTURE_WRAP_S, wrap),
        (Gl::TEXTURE_WRAP_T, Gl::CLAMP_TO_EDGE),
    ] {
        gl.tex_parameteri(Gl::TEXTURE_2D, key, value.cast_signed());
    }
    Ok(texture)
}
